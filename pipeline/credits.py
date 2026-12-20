"""Split each credit into ordered artists with a role.

Lookup order for a credit:
  1. hand overrides (data/curated/overrides.csv, kind=credit)
  2. accepted splits (data/curated/credits.csv), filled from the seed tables and reviewed AI passes
  3. a plain solo name passes through by rule: no separator word or sign, and the seed tables
     do not split it
Anything else is written to data/work/queue/credits.jsonl and the step stops. See `review`
for how queued credits become accepted splits.

`python -m pipeline.credits` builds; `python -m pipeline.credits review` merges AI passes.
"""
import csv
import json
import re
import sys

import pandas as pd

from pipeline import config
from pipeline.catalog import catalog_path, squash

ROLES = ("lead", "co-lead", "featured", "own band", "backing act", "producer/DJ")
CREDITS_PATH = config.CURATED / "credits.csv"
OVERRIDES_PATH = config.CURATED / "overrides.csv"
DOUBTFUL_PATH = config.CURATED / "doubtful_credits.csv"
QUEUE_PATH = config.QUEUE / "credits.jsonl"
DISPUTES_PATH = config.QUEUE / "credits_disputes.jsonl"
PASS_PATHS = [config.AI / "credits_pass1.jsonl", config.AI / "credits_pass2.jsonl"]
ADJUDICATED_PATH = config.AI / "credits_adjudicated.jsonl"
CREDIT_COLUMNS = ["credit", "artist", "position", "role", "source"]

# A word or sign that can join two acts. A credit without one is a single act.
SEPARATOR = re.compile(
    r"(?i)(\bfeat\b\.?|\bfeaturing\b|\bft\b\.?|\bwith\b|\band\b|&|\bx\b|,|/|\+|:|\bduet\b|\bpresents\b"
    r"|\bintroducing\b|\bor\b|\bvs\b\.?|\bstarring\b|\bhis\b|\bher\b|\bplus\b|\bmeets\b|\s-\s|\(|\by\b|\bn\b)"
)


# ---------------------------------------------------------------- inputs

def load_overrides(kind):
    if not OVERRIDES_PATH.exists():
        return {}
    df = pd.read_csv(OVERRIDES_PATH, dtype=str, keep_default_na=False)
    df = df.loc[df["kind"] == kind]
    return dict(zip(df["key"], df["value"]))


def parse_override(value):
    """'Name:role|Name:role' to [(name, role)]."""
    out = []
    for part in value.split("|"):
        name, role = part.rsplit(":", 1)
        if role not in ROLES:
            sys.exit(f"override role not known: {role!r} in {value!r}")
        out.append((name.strip(), role.strip()))
    return out


def load_accepted():
    if not CREDITS_PATH.exists():
        return {}
    df = pd.read_csv(CREDITS_PATH, dtype={"position": int}, keep_default_na=False)
    out = {}
    for credit, group in df.sort_values("position").groupby("credit", sort=False):
        out[credit] = list(zip(group["artist"], group["role"], group["source"]))
    return out


def seed_splits():
    """Credit to list of names from the older tables: GPT-4 splits with the split-fix sheet applied
    by whole name, plus the newer hand splits. Names are as the old tables wrote them."""
    raw = pd.read_csv(config.SEED / "splits_gpt4_2023.csv", keep_default_na=False)
    newer = pd.read_csv(config.SEED / "splits_newer.csv", keep_default_na=False)
    fixes = pd.read_csv(config.SEED / "sheet_split_fixes.csv", keep_default_na=False)
    out = {}
    for df in (raw, newer):
        for performer, names in zip(df["performer"], df["performers_list_str"]):
            out[performer] = [n.strip() for n in names.split("|") if n.strip()]
    for names in out.values():
        for fix in fixes.itertuples(index=False):
            if fix.split_part_1 in names and fix.split_part_2 in names:
                i = names.index(fix.split_part_1)
                names[:] = [n for n in names if n not in (fix.split_part_1, fix.split_part_2)]
                names.insert(i, fix.replace_with_this)
    return out


def is_plain_solo(credit, seed):
    if SEPARATOR.search(credit):
        return False
    return len(seed.get(credit, [credit])) <= 1


# ---------------------------------------------------------------- build

def build(n=None):
    n = n or config.top_n()
    catalog = pd.read_csv(catalog_path(n), keep_default_na=False)
    overrides = load_overrides("credit")
    accepted = load_accepted()
    seed = seed_splits()

    rows, queue = [], []
    examples = catalog.drop_duplicates("credit").set_index("credit")
    for credit in sorted(catalog["credit"].unique()):
        if credit in overrides:
            parts = [(name, role, "override") for name, role in parse_override(overrides[credit])]
        elif credit in accepted:
            parts = accepted[credit]
        elif is_plain_solo(credit, seed):
            parts = [(credit.strip(), "lead", "rule")]
        else:
            example = examples.loc[credit]
            queue.append({"credit": credit, "example": f"{example['title']} ({example['debut_date'][:4]})"})
            continue
        rows.extend((credit, name, i, role, source) for i, (name, role, source) in enumerate(parts))

    if queue:
        config.QUEUE.mkdir(parents=True, exist_ok=True)
        with QUEUE_PATH.open("w") as fh:
            for item in queue:
                fh.write(json.dumps(item, ensure_ascii=False) + "\n")
        sys.exit(
            f"{len(queue)} credits need splitting. They are in {QUEUE_PATH.relative_to(config.ROOT)}.\n"
            f"Fill them with two independent agent passes using pipeline/prompts/split_credits.md, written to\n"
            f"  {PASS_PATHS[0].relative_to(config.ROOT)} and {PASS_PATHS[1].relative_to(config.ROOT)}\n"
            f"then run `make review-credits`."
        )
    resolved = pd.DataFrame(rows, columns=CREDIT_COLUMNS)
    resolved.to_csv(config.WORK / f"credits_top{n}.csv", index=False)
    print(f"credits top {n}: {resolved['credit'].nunique()} credits, {len(resolved)} credit-artist rows; "
          f"sources: {resolved.drop_duplicates('credit')['source'].value_counts().to_dict()}")
    return resolved


# ---------------------------------------------------------------- review

# "Gerry And The Pacemakers": a person billed with their band. The split rules say split these, and the
# passes were inconsistent about it, so a one-artist answer for this shape always goes to adjudication.
LEADER_AND_BAND = re.compile(r"\S\s+(&|and|And|\+|with|With)\s+(The|the|His|Her)\s")

def read_jsonl(path):
    if not path.exists():
        return {}
    out = {}
    for line in path.read_text().splitlines():
        if line.strip():
            item = json.loads(line)
            out[item["credit"]] = item
    return out


def _names(answer):
    return [squash(a["name"]) for a in answer["artists"]]


def _roles(answer):
    return [a["role"] for a in answer["artists"]]


def _valid(answer):
    return bool(answer.get("artists")) and all(a.get("name") and a.get("role") in ROLES for a in answer["artists"])


def review():
    """Merge the AI passes for queued credits into credits.csv.

    Accepted when both passes give the same names in the same order with the same roles, both
    are confident (not low), and the seed tables, where they have the credit, name the same set
    of artists. Everything else is written to the disputes queue for an adjudicating pass, whose
    answers (credits_adjudicated.jsonl) are then accepted; the ones it marks doubtful go to the
    short list for David.
    """
    queue = read_jsonl(QUEUE_PATH)
    passes = [read_jsonl(path) for path in PASS_PATHS]
    adjudicated = read_jsonl(ADJUDICATED_PATH)
    seed = seed_splits()
    missing = [c for c in queue if any(c not in p for p in passes)]
    if missing:
        sys.exit(f"{len(missing)} queued credits have no answer in both passes, e.g. {missing[:3]}")

    accepted, disputes, doubtful = [], [], []
    for credit, item in queue.items():
        a, b = passes[0][credit], passes[1][credit]
        seed_names = seed.get(credit)
        agree = (
            _valid(a) and _valid(b)
            and _names(a) == _names(b) and _roles(a) == _roles(b)
            and "low" not in (a["confidence"], b["confidence"])
            and (seed_names is None or sorted(map(squash, seed_names)) == sorted(_names(a)))
            and not (LEADER_AND_BAND.search(credit) and len(a["artists"]) == 1)
        )
        if agree:
            source = "ai x2 + seed" if seed_names else "ai x2"
            accepted.append((credit, a["artists"], source))
            continue
        if credit in adjudicated:
            answer = adjudicated[credit]
            if not _valid(answer):
                sys.exit(f"adjudicated answer not valid: {credit}")
            accepted.append((credit, answer["artists"], "ai adjudicated"))
            if answer.get("doubtful"):
                doubtful.append({
                    "credit": credit, "example": item["example"],
                    "chosen": " | ".join(f"{x['name']} ({x['role']})" for x in answer["artists"]),
                    "question": answer.get("reason", ""),
                })
            continue
        disputes.append({
            "credit": credit, "example": item["example"], "seed": seed_names,
            "pass1": {k: a.get(k) for k in ("artists", "confidence", "reason")},
            "pass2": {k: b.get(k) for k in ("artists", "confidence", "reason")},
        })

    if disputes:
        with DISPUTES_PATH.open("w") as fh:
            for item in disputes:
                fh.write(json.dumps(item, ensure_ascii=False) + "\n")
        print(f"{len(accepted)} credits agreed. {len(disputes)} disputed credits are in "
              f"{DISPUTES_PATH.relative_to(config.ROOT)}; adjudicate them with pipeline/prompts/adjudicate_credits.md into "
              f"{ADJUDICATED_PATH.relative_to(config.ROOT)}, then run this again.")
        sys.exit(1)

    existing = pd.read_csv(CREDITS_PATH, keep_default_na=False) if CREDITS_PATH.exists() else pd.DataFrame(columns=CREDIT_COLUMNS)
    new_rows = [
        (credit, x["name"].strip(), i, x["role"], source)
        for credit, artists, source in accepted
        for i, x in enumerate(artists)
    ]
    merged = pd.concat([existing.loc[~existing["credit"].isin(queue)], pd.DataFrame(new_rows, columns=CREDIT_COLUMNS)])
    merged.sort_values(["credit", "position"]).to_csv(CREDITS_PATH, index=False, quoting=csv.QUOTE_MINIMAL)
    if doubtful:
        old = pd.read_csv(DOUBTFUL_PATH, keep_default_na=False) if DOUBTFUL_PATH.exists() else pd.DataFrame()
        pd.concat([old, pd.DataFrame(doubtful)]).drop_duplicates("credit", keep="last").sort_values("credit").to_csv(DOUBTFUL_PATH, index=False)
    print(f"accepted {len(accepted)} credits into {CREDITS_PATH.relative_to(config.ROOT)}; {len(doubtful)} doubtful")


if __name__ == "__main__":
    review() if sys.argv[1:] == ["review"] else build()
