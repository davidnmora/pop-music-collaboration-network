"""Paths and settings shared by every pipeline step."""
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

DATA = ROOT / "data"
INPUT = DATA / "input"  # who is on each song, artists and membership; received from the private data repo, committed
WORK = DATA / "work"  # intermediate files, not committed
BUILD = DATA / "build"  # build report, committed
WEB_DATA = ROOT / "web" / "public" / "data"

DEFAULT_TOP_N = 20


def top_n():
    return int(os.environ.get("TOP_N", DEFAULT_TOP_N))


def catalog_path(n):
    return INPUT / f"catalog_top{n}.csv"


def credits_path(n):
    return INPUT / f"credits_top{n}.csv"


def credit_artists_path(n):
    return INPUT / f"credit_artists_top{n}.csv"


def squash(value):
    import re
    return re.sub(r"[^a-z0-9]+", "", str(value).lower())


def load_overrides(kind):
    import pandas as pd
    path = INPUT / "overrides.csv"
    if not path.exists():
        return {}
    df = pd.read_csv(path, dtype=str, keep_default_na=False)
    df = df.loc[df["kind"] == kind]
    return dict(zip(df["key"], df["value"]))


def load_membership(node_ids):
    """Accepted membership links between artists in the graph. Stops if the graph has artists the membership
    check never saw."""
    import sys
    import pandas as pd
    if not (INPUT / "membership.csv").exists():
        return []
    scope = set(pd.read_csv(INPUT / "membership_scope.csv", keep_default_na=False)["artist_id"])
    unchecked = sorted(set(node_ids) - scope)
    if unchecked:
        sys.exit(f"{len(unchecked)} artists were never checked for membership, e.g. {unchecked[:5]}.\n"
                 f"Refresh membership in the private data repo (artists/), then run `make network` there.")
    table = pd.read_csv(INPUT / "membership.csv", keep_default_na=False, dtype=str)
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
