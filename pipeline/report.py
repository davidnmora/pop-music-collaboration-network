"""Build report: counts, checks and near-duplicate names, compared with the last build.

Writes data/build/report.json (read by the next build to compare and to stop if chart weeks fall)
and data/build/report.md for people. Neither holds the build time, so a rebuild with the same
inputs gives identical files.
"""
import json
import re
import sys
from collections import Counter
from difflib import SequenceMatcher

import pandas as pd

from pipeline import config
from pipeline.config import catalog_path, credits_path

REPORT_JSON = config.BUILD / "report.json"
REPORT_MD = config.BUILD / "report.md"


def components(nodes, links):
    parent = {n: n for n in nodes}

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    for a, b in links:
        parent[find(a)] = find(b)
    return Counter(find(n) for n in nodes)


def squash(value):
    return re.sub(r"[^a-z0-9]+", "", str(value).lower())


def near_duplicates(names):
    """Pairs of artist display names that differ only by a leading 'The' or by one or two letters."""
    keyed = sorted({(squash(re.sub(r"(?i)^the\s+", "", n)), n) for n in names})
    out = []
    for i, (ka, a) in enumerate(keyed):
        for kb, b in keyed[i + 1:]:
            if kb[:3] != ka[:3]:
                break
            if ka == kb or (len(ka) >= 6 and abs(len(ka) - len(kb)) <= 2 and _distance(ka, kb) <= 2):
                out.append((a, b))
    return out


def _distance(a, b):
    """Levenshtein distance, stopping early past 2."""
    if abs(len(a) - len(b)) > 2:
        return 3
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        if min(cur) > 2:
            return 3
        prev = cur
    return prev[-1]


def build(n=None):
    n = n or config.top_n()
    graph = json.loads((config.WEB_DATA / "graph.json").read_text())
    catalog = pd.read_csv(catalog_path(n), keep_default_na=False)
    credits = pd.read_csv(credits_path(n), keep_default_na=False)
    hot100 = pd.read_csv(config.INPUT / "chart_weeks.csv")
    aliases = pd.read_csv(config.INPUT / "aliases.csv", keep_default_na=False)
    artists = pd.read_csv(config.INPUT / "artists.csv", keep_default_na=False)

    nodes = [node["id"] for node in graph["nodes"]]
    pairs = [(link["source"], link["target"]) for link in graph["links"]]
    comp = components(nodes, pairs)
    sizes = sorted(comp.values(), reverse=True)
    song_debut = {s["id"]: s["debut"] for s in graph["songs"]}
    first_link_date = [min(song_debut[s] for s in link["songs"]) for link in graph["links"]]
    role_counts = Counter(a["role"] for s in graph["songs"] for a in s["artists"])
    own_band_only = sum(
        1 for link in graph["links"]
        if all(any(a["role"] == "own band" for a in next(s for s in graph["songs"] if s["id"] == sid)["artists"]) for sid in link["songs"])
    )
    top = sorted(graph["nodes"], key=lambda x: (-x["collaborators"], x["id"]))[:25]

    counts = {
        "chart_weeks": int(hot100["chart_date"].nunique()),
        "chart_weeks_from_second_source": int(hot100.loc[hot100["source"] == "second", "chart_date"].nunique()),
        "songs_top_n": int(len(catalog)),
        "credits": int(catalog["credit"].nunique()),
        "credits_multi_artist": int((credits.groupby("credit").size() > 1).sum()),
        "billed_names": int(aliases["name"].nunique()),
        "artist_ids": len(artists),
        "artists_with_link": len(nodes),
        "links": len(pairs),
        "collaborative_songs": len(graph["songs"]),
        "components": len(sizes),
        "largest_component": sizes[0] if sizes else 0,
        "two_artist_components": sum(1 for s in sizes if s == 2),
        "links_only_own_band": own_band_only,
        "islands_dropped_single_credit": int(len(pd.read_csv(config.WORK / "dropped_islands.csv"))),
        "artists_dropped_in_islands": int(pd.read_csv(config.WORK / "dropped_islands.csv")["artists"].sum()),
        "membership_links": len(graph["membership"]),
        "components_with_membership": len(components(nodes, pairs + [(m["member"], m["group"]) for m in graph["membership"]])),
        "links_first_before_1990": sum(1 for d in first_link_date if d < "1990"),
        "links_first_from_2000": sum(1 for d in first_link_date if d >= "2000"),
    }
    report = {
        "top_n": n,
        "chart_weeks_through": graph["meta"]["chartWeeksThrough"],
        "counts": counts,
        "credit_sources": {k: int(v) for k, v in credits.drop_duplicates("credit")["source"].value_counts().sort_index().items()},
        "roles": dict(sorted(role_counts.items())),
        "most_connected": [[x["name"], x["collaborators"]] for x in top],
        "near_duplicate_names": [list(p) for p in near_duplicates(sorted(set(artists["name"])))],
    }

    previous = json.loads(REPORT_JSON.read_text()) if REPORT_JSON.exists() else None
    config.BUILD.mkdir(parents=True, exist_ok=True)
    REPORT_JSON.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n")
    REPORT_MD.write_text(_markdown(report, previous))
    print(REPORT_MD.read_text())
    if previous and previous.get("top_n") == n:
        fell = [k for k in ("chart_weeks", "songs_top_n") if counts[k] < previous["counts"].get(k, 0)]
        if fell:
            sys.exit(f"counts fell since the last build: {fell}")


def _markdown(report, previous):
    prev = (previous or {}).get("counts", {}) if (previous or {}).get("top_n") == report["top_n"] else {}
    lines = [f"# Build report: Top {report['top_n']}", "",
             f"Chart weeks through {report['chart_weeks_through']}.", "",
             "| Measure | Value | Last build |", "|---|---|---|"]
    for key, value in report["counts"].items():
        last = prev.get(key, "")
        lines.append(f"| {key.replace('_', ' ')} | {value:,} | {'' if last == '' else format(last, ',')} |")
    lines += ["", "**Credit sources:** " + ", ".join(f"{k} {v:,}" for k, v in report["credit_sources"].items()),
              "", "**Roles on collaborative songs:** " + ", ".join(f"{k} {v:,}" for k, v in report["roles"].items()),
              "", "**Most collaborators:** " + ", ".join(f"{name} {c}" for name, c in report["most_connected"]),
              "", f"**Artist names that differ only by 'The' or one or two letters** ({len(report['near_duplicate_names'])}), "
              "checked by the alias passes; listed so a person can look again:", ""]
    lines += [f"- {a} / {b}" for a, b in report["near_duplicate_names"]]
    return "\n".join(lines) + "\n"


if __name__ == "__main__":
    build()
