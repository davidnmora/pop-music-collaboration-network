"""Group membership links: which artists in the graph are or were members of which groups in it.

A membership link joins two artists already in the graph and never adds one. It is drawn apart from collaborations
and does not count toward an artist's collaborators.

Steps, run by hand when the graph gains artists (the build itself makes no network or AI calls):

  python -m pipeline.membership wikidata
      Find each graph artist on Wikidata (exact label or alias, music acts only, else the search API), then fetch
      `member of` (P463), `has part` (P527) and `part of` (P361) claims between them, with start and end years.
      Writes data/curated/wikidata_ids.csv and data/curated/membership_wikidata.csv (both committed, so a rebuild
      needs no network), and the agent queue data/work/queue/membership.jsonl plus data/work/queue/artists.tsv.
  Two independent agent passes answer the queue with pipeline/prompts/membership.md, written to
      data/curated/ai/membership_pass1.jsonl and membership_pass2.jsonl.
  python -m pipeline.membership review
      Accepts a link when both passes give it. Links only one pass gives go to a disputes file, settled by an
      adjudicating pass (data/curated/ai/membership_adjudicated.jsonl). Writes data/curated/membership.csv and
      data/curated/membership_scope.csv (the artists that were checked). Hand overrides (kind `member`: key
      `member_id>group_id`, value `start-end` to add or `drop` to remove) always win.

graph.py reads membership.csv and stops if the graph holds an artist that was not in the checked scope.
"""
import hashlib
import json
import re
import sys
import time

import pandas as pd
import requests

from pipeline import config
from pipeline.credits import load_overrides

WD_DIR = config.RAW / "wikidata"
IDS_PATH = config.CURATED / "wikidata_ids.csv"
WD_LINKS_PATH = config.CURATED / "membership_wikidata.csv"
QUEUE_PATH = config.QUEUE / "membership.jsonl"
ARTISTS_TSV = config.QUEUE / "artists.tsv"
PASS_PATHS = [config.AI / "membership_pass1.jsonl", config.AI / "membership_pass2.jsonl"]
ADJUDICATED_PATH = config.AI / "membership_adjudicated.jsonl"
DISPUTES_PATH = config.QUEUE / "membership_disputes.jsonl"
MEMBERSHIP_PATH = config.CURATED / "membership.csv"
SCOPE_PATH = config.CURATED / "membership_scope.csv"
DOUBTFUL_PATH = config.CURATED / "doubtful_membership.csv"

SPARQL = "https://query.wikidata.org/sparql"
API = "https://www.wikidata.org/w/api.php"
HEADERS = {"User-Agent": "pop-graph-builder/0.1 (https://github.com/; research script)"}
COLUMNS = ["member_id", "group_id", "start", "end", "source", "source_link"]

# A music act: a musical group (or subclass), or a person with a music occupation, instrument, voice type,
# record label or genre.
MUSIC_FILTER = """
  { ?item wdt:P31/wdt:P279* wd:Q215380 . BIND("group" AS ?kind) }
  UNION { ?item wdt:P31 wd:Q5 . FILTER EXISTS { ?item wdt:P106/wdt:P279* wd:Q639669 } BIND("person" AS ?kind) }
  UNION { ?item wdt:P31 wd:Q5 . FILTER EXISTS { ?item wdt:P264|wdt:P1303|wdt:P412|wdt:P136 [] } BIND("person" AS ?kind) }
"""


def graph_nodes():
    graph = json.loads((config.WEB_DATA / "graph.json").read_text())
    return graph["nodes"], graph["links"]


def sparql(query, retries=4):
    for attempt in range(retries):
        r = requests.post(SPARQL, data={"query": query, "format": "json"}, headers=HEADERS, timeout=120)
        if r.status_code == 200:
            return r.json()["results"]["bindings"]
        time.sleep(5 * (attempt + 1))
    r.raise_for_status()


def _qid(uri):
    return uri.rsplit("/", 1)[-1]


def _year(value):
    m = re.match(r"^(-?\d{4})", value or "")
    return int(m.group(1)) if m else None


def _digest(text):
    return hashlib.sha1(text.encode()).hexdigest()[:10]


def _cached(name, fetch):
    WD_DIR.mkdir(parents=True, exist_ok=True)
    path = WD_DIR / name
    if path.exists():
        return json.loads(path.read_text())
    data = fetch()
    path.write_text(json.dumps(data, ensure_ascii=False))
    return data


def label_matches(names):
    """Exact English label or alias -> music items, with their kind and number of sitelinks."""
    out = []
    for k in range(0, len(names), 80):
        chunk = names[k:k + 80]
        values = " ".join(json.dumps(n, ensure_ascii=False) + "@en" for n in chunk)
        query = f"""SELECT DISTINCT ?name ?item ?kind ?links WHERE {{
          VALUES ?name {{ {values} }}
          ?item rdfs:label|skos:altLabel ?name .
          {MUSIC_FILTER}
          ?item wikibase:sitelinks ?links .
        }}"""
        out += _cached(f"labels_{_digest(chr(10).join(chunk))}.json", lambda: sparql(query))
    return out


def search(name):
    def fetch():
        for attempt in range(6):
            r = requests.get(API, params={"action": "wbsearchentities", "search": name, "language": "en", "type": "item",
                                          "limit": 7, "format": "json"}, headers=HEADERS, timeout=60)
            if r.status_code != 429:
                break
            time.sleep(int(r.headers.get("Retry-After", 0)) or 5 * (attempt + 1))
        r.raise_for_status()
        time.sleep(0.3)
        return [hit["id"] for hit in r.json().get("search", [])]
    safe = re.sub(r"[^A-Za-z0-9]+", "_", name)[:60]
    return _cached(f"search_{safe}_{_digest(name)}.json", fetch)


def music_items(qids):
    """Which of these items are music acts, with kind and sitelinks."""
    if not qids:
        return {}
    values = " ".join(f"wd:{q}" for q in qids)
    rows = sparql(f"""SELECT DISTINCT ?item ?kind ?links WHERE {{
      VALUES ?item {{ {values} }} {MUSIC_FILTER} ?item wikibase:sitelinks ?links . }}""")
    return {_qid(r["item"]["value"]): (r["kind"]["value"], int(r["links"]["value"])) for r in rows}


def resolve(nodes):
    """artist id -> (qid, how). Exact label matches on the display name first, then on billed names, then search."""
    names_of = {n["id"]: [n["name"]] + [b for b in n["billedNames"] if b != n["name"]] for n in nodes}
    all_names = sorted({x for names in names_of.values() for x in names})
    by_name = {}
    for row in label_matches(all_names):
        by_name.setdefault(row["name"]["value"], []).append(
            (int(row["links"]["value"]), _qid(row["item"]["value"]), row["kind"]["value"]))
    expected = {n["id"]: n["type"] for n in nodes}

    def best(cands, artist_id):
        if not cands:
            return None
        kind = {"individual": "person", "group": "group"}.get(expected[artist_id])
        fitting = [c for c in cands if kind is None or c[2] == kind] or cands
        return max(fitting, key=lambda c: (c[0], c[1]))[1]

    out = {}
    for artist_id, names in names_of.items():
        for name in names:
            q = best(by_name.get(name, []), artist_id)
            if q:
                out[artist_id] = (q, "label" if name == names[0] else "billed label")
                break
    missing = [a for a in names_of if a not in out]
    print(f"wikidata: {len(out)} of {len(names_of)} artists by exact label; searching {len(missing)}")
    for artist_id in missing:
        hits = search(names_of[artist_id][0])
        info = music_items(hits) if hits else {}
        kind = {"individual": "person", "group": "group"}.get(expected[artist_id])
        ranked = [q for q in hits if q in info and (kind is None or info[q][0] == kind)] or [q for q in hits if q in info]
        if ranked:
            out[artist_id] = (ranked[0], "search")
    return out


def claims(qids):
    rows = []
    qids = sorted(qids)
    for k in range(0, len(qids), 150):
        values = " ".join(f"wd:{q}" for q in qids[k:k + 150])
        rows += sparql(f"""SELECT ?a ?prop ?b ?start ?end WHERE {{
          VALUES ?a {{ {values} }}
          VALUES (?p ?ps ?prop) {{ (p:P463 ps:P463 "P463") (p:P527 ps:P527 "P527") (p:P361 ps:P361 "P361") }}
          ?a ?p ?st . ?st ?ps ?b .
          OPTIONAL {{ ?st pq:P580 ?start }} OPTIONAL {{ ?st pq:P582 ?end }}
        }}""")
    return rows


def wikidata():
    nodes, links = graph_nodes()
    ids = resolve(nodes)
    name = {n["id"]: n["name"] for n in nodes}
    pd.DataFrame(
        [(a, name[a], q, how) for a, (q, how) in sorted(ids.items())], columns=["artist_id", "name", "qid", "match"]
    ).to_csv(IDS_PATH, index=False)
    by_qid = {}
    for a, (q, _) in ids.items():
        by_qid.setdefault(q, []).append(a)
    found = {}
    for r in claims(by_qid):
        a, b, prop = _qid(r["a"]["value"]), _qid(r["b"]["value"]), r["prop"]["value"]
        if b not in by_qid or a == b:
            continue
        # P463 and P361: a is a member/part of b. P527: b is a part of a.
        member_q, group_q = (a, b) if prop in ("P463", "P361") else (b, a)
        for m in by_qid[member_q]:
            for g in by_qid[group_q]:
                if m == g:
                    continue
                cur = found.setdefault((m, g), {"start": None, "end": None, "claims": set(), "qids": (member_q, group_q)})
                cur["claims"].add(prop)
                s, e = _year(r.get("start", {}).get("value")), _year(r.get("end", {}).get("value"))
                if s and (cur["start"] is None or s < cur["start"]):
                    cur["start"] = s
                if e and (cur["end"] is None or e > cur["end"]):
                    cur["end"] = e
    rows = [
        (m, g, v["start"] or "", v["end"] or "", "wikidata " + "+".join(sorted(v["claims"])),
         f"https://www.wikidata.org/wiki/{v['qids'][1]}")
        for (m, g), v in sorted(found.items())
    ]
    pd.DataFrame(rows, columns=COLUMNS).to_csv(WD_LINKS_PATH, index=False)
    print(f"wikidata: {len(ids)} artists matched, {len(rows)} membership claims between graph artists")
    write_queue(nodes, links)


def write_queue(nodes, links):
    """One item per act that is not known to be a single person, with the members Wikidata proposes."""
    wd = pd.read_csv(WD_LINKS_PATH, keep_default_na=False)
    ids = pd.read_csv(IDS_PATH, keep_default_na=False).set_index("artist_id")["qid"].to_dict()
    name = {n["id"]: n["name"] for n in nodes}
    collab = {}
    for l in links:
        collab.setdefault(l["source"], set()).add(l["target"])
        collab.setdefault(l["target"], set()).add(l["source"])
    proposed = {}
    for r in wd.itertuples(index=False):
        proposed.setdefault(r.group_id, []).append(r.member_id)
    config.QUEUE.mkdir(parents=True, exist_ok=True)
    count = 0
    with QUEUE_PATH.open("w") as fh:
        for n in sorted(nodes, key=lambda n: n["id"]):
            if n["type"] == "individual" and n["id"] not in proposed:
                continue
            fh.write(json.dumps({
                "group": n["id"],
                "name": n["name"],
                "billed": n["billedNames"],
                "type": n["type"],
                "years": f"{n['firstCollab'][:4]}-{n['lastCollab'][:4]}",
                "wikidata": ids.get(n["id"], ""),
                "wikidata_members": sorted(name[m] for m in proposed.get(n["id"], [])),
                "collaborators": sorted(name[c] for c in collab.get(n["id"], [])),
            }, ensure_ascii=False) + "\n")
            count += 1
    with ARTISTS_TSV.open("w") as fh:
        fh.write("id\tname\ttype\tyears\n")
        for n in sorted(nodes, key=lambda n: n["name"].lower()):
            fh.write(f"{n['id']}\t{n['name']}\t{n['type']}\t{n['firstCollab'][:4]}-{n['lastCollab'][:4]}\n")
    print(f"queue: {count} acts in {QUEUE_PATH.relative_to(config.ROOT)}, artist list in "
          f"{ARTISTS_TSV.relative_to(config.ROOT)}. Answer with pipeline/prompts/membership.md (two passes), "
          f"then run `python -m pipeline.membership review`.")


# ---------------------------------------------------------------- review

def _read(path):
    return [json.loads(l) for l in path.read_text().splitlines() if l.strip()] if path.exists() else []


def _years(answers):
    """Start and end agreed within two years by every answer that gives them, else blank."""
    out = []
    for key in ("start", "end"):
        values = [a.get(key) for a in answers if isinstance(a.get(key), int)]
        if values and len(values) == len(answers) and max(values) - min(values) <= 2:
            out.append(min(values) if key == "start" else max(values))
        else:
            out.append("")
    return out


def review():
    nodes, _ = graph_nodes()
    node_ids = {n["id"] for n in nodes}
    queued = {item["group"] for item in _read(QUEUE_PATH)}
    passes = []
    for path in PASS_PATHS:
        if not path.exists():
            sys.exit(f"missing {path.relative_to(config.ROOT)}")
        answers = {}
        for item in _read(path):
            for m in item["members"]:
                if m["id"] not in node_ids or item["group"] not in node_ids or m["id"] == item["group"]:
                    print(f"{path.name}: unknown or self id ignored: {m['id']} in {item['group']}")
                    continue
                answers[(m["id"], item["group"])] = m
        missing = queued - {item["group"] for item in _read(path)}
        if missing:
            sys.exit(f"{path.name} has no answer for {len(missing)} acts, e.g. {sorted(missing)[:5]}")
        passes.append(answers)

    wd = pd.read_csv(WD_LINKS_PATH, keep_default_na=False)
    wd_rows = {(r.member_id, r.group_id): r for r in wd.itertuples(index=False)}
    a, b = passes
    agreed = {k for k in a.keys() & b.keys() if a[k].get("confidence") != "low" and b[k].get("confidence") != "low"}
    one_sided = (a.keys() | b.keys()) - agreed
    adjudicated = {(x["member"], x["group"]): x for x in _read(ADJUDICATED_PATH)}
    disputes = []
    accepted, doubtful = {}, []
    for key in sorted(agreed):
        accepted[key] = [a[key], b[key]]
    for key in sorted(one_sided):
        if key in adjudicated:
            x = adjudicated[key]
            if x["member_of"]:
                accepted[key] = [x]
            if x.get("doubtful"):
                doubtful.append({"member": key[0], "group": key[1], "kept": x["member_of"], "question": x.get("reason", "")})
        else:
            given = a.get(key) or b.get(key)
            disputes.append({"member": key[0], "group": key[1], "in_wikidata": key in wd_rows,
                             "pass1": a.get(key), "pass2": b.get(key), "reason": given.get("reason", "")})
    if disputes:
        with DISPUTES_PATH.open("w") as fh:
            for item in disputes:
                fh.write(json.dumps(item, ensure_ascii=False) + "\n")
        print(f"{len(agreed)} membership links agreed. {len(disputes)} given by one pass only are in "
              f"{DISPUTES_PATH.relative_to(config.ROOT)}; adjudicate them into {ADJUDICATED_PATH.relative_to(config.ROOT)} "
              f"(one line each: {{\"member\", \"group\", \"member_of\", \"start\", \"end\", \"doubtful\", \"reason\"}}), "
              f"then run this again.")
        sys.exit(1)

    rows = []
    for (m, g), answers in sorted(accepted.items()):
        w = wd_rows.get((m, g))
        start, end = _years(answers)
        if w is not None and (w.start or w.end):
            start, end = w.start or start, w.end or end
            source, link = w.source + " + ai", w.source_link
        elif w is not None:
            source, link = w.source + " + ai", w.source_link
        else:
            source, link = "ai x2" if len(answers) == 2 else "ai adjudicated", ""
        rows.append([m, g, start, end, source, link])
    for key, value in load_overrides("member").items():
        m, g = key.split(">")
        rows = [r for r in rows if (r[0], r[1]) != (m, g)]
        if value != "drop":
            s, e = (value.split("-") + [""])[:2]
            rows.append([m, g, s, e, "override", ""])
    table = pd.DataFrame(rows, columns=COLUMNS).sort_values(["group_id", "member_id"])
    table.to_csv(MEMBERSHIP_PATH, index=False)
    pd.DataFrame(sorted(node_ids), columns=["artist_id"]).to_csv(SCOPE_PATH, index=False)
    # A hand override settles a doubtful link, so only unsettled ones stay on the list.
    settled = {tuple(k.split(">")) for k in load_overrides("member")}
    doubtful = [d for d in doubtful if (d["member"], d["group"]) not in settled]
    if doubtful:
        pd.DataFrame(doubtful, columns=["member", "group", "kept", "question"]).to_csv(DOUBTFUL_PATH, index=False)
    else:
        DOUBTFUL_PATH.unlink(missing_ok=True)
    in_wd = sum(1 for r in rows if r[4].startswith("wikidata"))
    print(f"membership: {len(rows)} links ({in_wd} also in Wikidata, {len(wd_rows) - in_wd} Wikidata claims rejected); "
          f"{len(doubtful)} doubtful")


def load_membership(node_ids):
    """Accepted membership links between artists in the graph, for graph.py. Stops if the graph has artists the
    membership check never saw."""
    if not MEMBERSHIP_PATH.exists():
        return []
    scope = set(pd.read_csv(SCOPE_PATH, keep_default_na=False)["artist_id"])
    unchecked = sorted(set(node_ids) - scope)
    if unchecked:
        sys.exit(f"{len(unchecked)} artists were never checked for membership, e.g. {unchecked[:5]}.\n"
                 f"Run `python -m pipeline.membership wikidata`, answer the queue, then `python -m pipeline.membership review`.")
    table = pd.read_csv(MEMBERSHIP_PATH, keep_default_na=False, dtype=str)
    out = []
    for r in table.itertuples(index=False):
        if r.member_id in node_ids and r.group_id in node_ids:
            link = {"member": r.member_id, "group": r.group_id}
            if r.start:
                link["start"] = int(r.start)
            if r.end:
                link["end"] = int(r.end)
            out.append(link)
    return out


if __name__ == "__main__":
    {"wikidata": wikidata, "review": review}[sys.argv[1]]()
