"""Map every billed name to one artist id.

Lookup order for a name:
  1. hand overrides (data/curated/overrides.csv, kind=alias: name -> artist id; kind=drop: name -> "")
  2. accepted aliases (data/curated/aliases.csv), filled from the seed merge sheets and reviewed AI passes
  3. names equal once case, spacing and punctuation are removed share an id by rule
Names not yet in aliases.csv are queued for the alias passes, and the step stops.

The alias passes see the whole list of names, because the step has no way to know that
"Puff Daddy" and "Diddy" are one person. Names that differ only by "The" or by one or two
letters are listed in the build report whatever the passes say.

`python -m pipeline.artists` builds; `python -m pipeline.artists review` merges alias passes.
"""
import json
import re
import sys
import unicodedata

import pandas as pd

from pipeline import config
from pipeline.catalog import catalog_path, squash
from pipeline.credits import load_overrides, read_jsonl

ALIASES_PATH = config.CURATED / "aliases.csv"
ARTISTS_PATH = config.CURATED / "artists.csv"
QUEUE_PATH = config.QUEUE / "aliases.jsonl"
PASS_PATHS = [config.AI / "aliases_pass1.jsonl", config.AI / "aliases_pass2.jsonl"]
ADJUDICATED_PATH = config.AI / "aliases_adjudicated.jsonl"
DISPUTES_PATH = config.QUEUE / "aliases_disputes.jsonl"
DOUBTFUL_PATH = config.CURATED / "doubtful_aliases.csv"


def slug(name):
    text = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()
    text = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return text or "artist-" + "-".join(f"{ord(c):x}" for c in name.strip())


def billed_names(n):
    credits = pd.read_csv(config.WORK / f"credits_top{n}.csv", keep_default_na=False)
    catalog = pd.read_csv(catalog_path(n), keep_default_na=False)
    joined = credits.merge(catalog[["credit", "title", "debut_date"]], on="credit")
    return joined


def seed_aliases():
    """Billed name -> preferred name from the merge sheet and the corrected names in the gender sheet."""
    out = {}
    merges = pd.read_csv(config.SEED / "sheet_merges.csv", keep_default_na=False)
    for row in merges.itertuples(index=False):
        for name in (row.name_1, row.name_2, row.name_3, row.name_4):
            if name:
                out[name] = row.final_name_to_use
    unknown = pd.read_csv(config.SEED / "sheet_unknown_gender.csv", keep_default_na=False)
    for row in unknown.itertuples(index=False):
        if row.correct_name and row.correct_name != row.performer:
            out[row.performer] = row.correct_name
    return out


def load_aliases():
    if not ALIASES_PATH.exists():
        return {}
    df = pd.read_csv(ALIASES_PATH, keep_default_na=False)
    return dict(zip(df["name"], df["artist_id"]))


# ---------------------------------------------------------------- build

def build(n=None):
    n = n or config.top_n()
    rows = billed_names(n)
    names = sorted(rows["artist"].unique())
    overrides = load_overrides("alias")
    drops = set(load_overrides("drop"))
    aliases = load_aliases()

    unknown = [name for name in names if name not in overrides and name not in aliases and name not in drops]
    if unknown:
        _queue(rows, names)
        sys.exit(
            f"{len(unknown)} billed names have no artist id yet, e.g. {unknown[:5]}.\n"
            f"The full name list is in {QUEUE_PATH.relative_to(config.ROOT)}. Fill it with two independent agent passes "
            f"using pipeline/prompts/aliases.md, written to\n  {PASS_PATHS[0].relative_to(config.ROOT)} and "
            f"{PASS_PATHS[1].relative_to(config.ROOT)}\nthen run `make review-aliases`."
        )
    mapping = {name: overrides.get(name, aliases.get(name)) for name in names if name not in drops}
    rows = rows.loc[~rows["artist"].isin(drops)].assign(artist_id=lambda d: d["artist"].map(mapping))
    rows.to_csv(config.WORK / f"credit_artists_top{n}.csv", index=False)
    write_artist_table(rows)
    print(f"artists top {n}: {len(names)} billed names -> {rows['artist_id'].nunique()} artist ids "
          f"({len(drops & set(names))} names dropped)")
    return rows


def write_artist_table(rows):
    """artists.csv: one row per artist id. Rows already there are kept as they are (gender, a TODO, would be added here);
    new ids get a type from the seed table when any of their billed names is in it, and gender `unknown`."""
    aliases = pd.read_csv(ALIASES_PATH, keep_default_na=False)
    display = dict(zip(aliases["artist_id"], aliases["display_name"]))
    display.update(load_overrides("display"))
    seed = pd.read_csv(config.SEED / "gender_2023.csv", keep_default_na=False)
    seed_type = {}
    for performer, kind in zip(seed["performer"], seed["type"]):
        if kind in ("individual", "group"):
            seed_type.setdefault(performer, set()).add(kind)
    existing = pd.read_csv(ARTISTS_PATH, keep_default_na=False) if ARTISTS_PATH.exists() else None
    if existing is not None:  # drop ids that no longer exist, e.g. after a wrong merge is undone
        existing = existing.loc[existing["artist_id"].isin(set(aliases["artist_id"]))]
    known = set(existing["artist_id"]) if existing is not None else set()
    new = []
    for artist_id, group in rows.groupby("artist_id"):
        if artist_id in known:
            continue
        kinds = set().union(*[seed_type.get(name, set()) for name in group["artist"].unique()])
        kind = kinds.pop() if len(kinds) == 1 else "unknown"
        new.append((artist_id, display.get(artist_id, artist_id), kind, "unknown", "seed 2023" if kind != "unknown" else "", ""))
    columns = ["artist_id", "name", "type", "gender", "source", "source_link"]
    table = pd.concat([existing, pd.DataFrame(new, columns=columns)]) if existing is not None else pd.DataFrame(new, columns=columns)
    table["name"] = [display.get(i, n) for i, n in zip(table["artist_id"], table["name"])]
    table.sort_values("artist_id").to_csv(ARTISTS_PATH, index=False)


def _queue(rows, names):
    span = rows.groupby("artist").agg(first=("debut_date", "min"), last=("debut_date", "max"), example=("title", "first"))
    config.QUEUE.mkdir(parents=True, exist_ok=True)
    with QUEUE_PATH.open("w") as fh:
        for name in names:
            s = span.loc[name]
            fh.write(json.dumps({"name": name, "years": f"{s['first'][:4]}-{s['last'][:4]}", "example": s["example"]},
                                ensure_ascii=False) + "\n")


# ---------------------------------------------------------------- review

class Groups:
    """Union-find over names."""

    def __init__(self):
        self.parent = {}

    def find(self, x):
        self.parent.setdefault(x, x)
        while self.parent[x] != x:
            self.parent[x] = self.parent[self.parent[x]]
            x = self.parent[x]
        return x

    def union(self, a, b):
        self.parent[self.find(a)] = self.find(b)

    def sets(self):
        out = {}
        for x in self.parent:
            out.setdefault(self.find(x), set()).add(x)
        return [s for s in out.values() if len(s) > 1]


def _pairs(sets):
    return {frozenset((a, b)) for s in sets for a in s for b in s if a < b}


def review(n=None):
    """Turn the alias passes into aliases.csv.

    A pair of names is merged when both passes put them together (and neither with low confidence), or
    when the rules do: same squashed form, or the seed merge sheets. Pairs only one pass proposes go to
    the disputes queue; the adjudicated answers then decide them.
    """
    n = n or config.top_n()
    queue = [json.loads(l)["name"] for l in QUEUE_PATH.read_text().splitlines() if l.strip()]
    names = set(queue)
    passes = []
    for path in PASS_PATHS:
        if not path.exists():
            sys.exit(f"missing {path.relative_to(config.ROOT)}")
        items = [json.loads(l) for l in path.read_text().splitlines() if l.strip()]
        # A name can leave the queue when a credit is later split differently; drop it from the sets.
        gone = sorted({x for item in items for x in item["names"] if x not in names})
        if gone:
            print(f"{path.name}: {len(gone)} names no longer billed, ignored: {gone[:5]}")
        for item in items:
            item["names"] = [x for x in item["names"] if x in names]
            if item.get("preferred") not in item["names"] and item["names"]:
                item["preferred"] = item["names"][0]
        passes.append([item for item in items if len(item["names"]) > 1])

    preferred = {}
    groups = Groups()
    for name in queue:
        groups.find(name)
    # Rule: same squashed form.
    by_squash = {}
    for name in queue:
        if squash(name):  # names with no letters or digits ("?", "¥$") are never merged by rule
            by_squash.setdefault(squash(name), []).append(name)
    for same in by_squash.values():
        for other in same[1:]:
            groups.union(other, same[0])
    # Seed merge sheets, where both names are billed.
    for name, target in seed_aliases().items():
        if name in names and target in names:
            groups.union(name, target)
        if name in names:
            preferred.setdefault(name, target)

    pass_pairs = []
    for p in passes:
        pairs = set()
        for item in p:
            if item["confidence"] != "low":
                pairs |= _pairs([set(item["names"])])
        pass_pairs.append(pairs)
    agreed = pass_pairs[0] & pass_pairs[1]
    one_sided = (pass_pairs[0] | pass_pairs[1]) - agreed
    for item in [i for p in passes for i in p if i["confidence"] == "low"]:
        one_sided |= _pairs([set(item["names"])])
    for pair in agreed:
        a, b = sorted(pair)
        groups.union(a, b)
    one_sided = {pair for pair in one_sided if groups.find(min(pair)) != groups.find(max(pair))}

    adjudicated = read_jsonl_pairs(ADJUDICATED_PATH)
    disputes, doubtful = [], []
    for pair in sorted(one_sided, key=sorted):
        key = " || ".join(sorted(pair))
        if key in adjudicated:
            answer = adjudicated[key]
            if answer["same"]:
                groups.union(*sorted(pair))
            if answer.get("doubtful"):
                doubtful.append({"names": key, "merged": answer["same"], "question": answer.get("reason", "")})
        else:
            disputes.append({"pair": key, "names": sorted(pair)})
    if disputes:
        with DISPUTES_PATH.open("w") as fh:
            for item in disputes:
                fh.write(json.dumps(item, ensure_ascii=False) + "\n")
        print(f"{len(agreed)} alias pairs agreed. {len(disputes)} pairs only one pass proposed are in "
              f"{DISPUTES_PATH.relative_to(config.ROOT)}; adjudicate them into {ADJUDICATED_PATH.relative_to(config.ROOT)} "
              f"(one line per pair: {{\"pair\", \"same\", \"confidence\", \"doubtful\", \"reason\"}}), then run this again.")
        sys.exit(1)

    for p in passes:
        for item in p:
            for name in item["names"]:
                preferred.setdefault(name, item["preferred"])
    _write(queue, groups, preferred, n)
    if doubtful:
        pd.DataFrame(doubtful).sort_values("names").to_csv(DOUBTFUL_PATH, index=False)
    print(f"aliases: {len(queue)} names -> {len({groups.find(x) for x in queue})} artists; {len(doubtful)} doubtful")


def read_jsonl_pairs(path):
    if not path.exists():
        return {}
    return {json.loads(l)["pair"]: json.loads(l) for l in path.read_text().splitlines() if l.strip()}


def _write(queue, groups, preferred, n):
    """aliases.csv: every billed name with its artist id. The id is the slug of the group's display name,
    which is the preferred name the passes or sheets give if it is billed, else the most billed spelling."""
    rows = billed_names(n)
    counts = rows.groupby("artist")["title"].nunique()
    members = {}
    for name in queue:
        members.setdefault(groups.find(name), []).append(name)
    out, used = [], {}
    for root, group in members.items():
        votes = [preferred[x] for x in group if preferred.get(x) in group]
        display = (
            max(set(votes), key=lambda v: (votes.count(v), counts.get(v, 0), v)) if votes
            else max(group, key=lambda v: (counts.get(v, 0), v))
        )
        artist_id = slug(display)
        if artist_id in used and used[artist_id] != root:
            artist_id = f"{artist_id}-{len(used)}"
        used[artist_id] = root
        out += [(name, artist_id, display) for name in group]
    df = pd.DataFrame(out, columns=["name", "artist_id", "display_name"]).sort_values(["artist_id", "name"])
    df.to_csv(ALIASES_PATH, index=False)


if __name__ == "__main__":
    review() if sys.argv[1:] == ["review"] else build()
