"""Build the collaboration graph and write the file the site loads.

A link joins every two artists on one credit. Artists with no link are dropped. Link dates come
from the song's first week anywhere on the Hot 100 (debut), the first Top N week is kept too.

Output: web/public/data/graph.json, and data/work/graph_top{N}_*.csv for the report.
The file holds no build time, so the same inputs give the same bytes.
"""
import json
import sys
from itertools import combinations

import pandas as pd

from pipeline import config
from pipeline.catalog import catalog_path
from pipeline.credits import load_overrides
from pipeline.membership import load_membership

ARTISTS_PATH = config.CURATED / "artists.csv"


def load_artist_table(ids):
    """artists.csv rows for these ids; unknown type and gender where missing."""
    if ARTISTS_PATH.exists():
        table = pd.read_csv(ARTISTS_PATH, keep_default_na=False).set_index("artist_id")
    else:
        table = pd.DataFrame(columns=["name", "type", "gender", "source", "source_link"])
    return table.reindex(sorted(ids))


def drop_single_credit_islands(links, songs, song_by_id):
    """Drop every connected group whose links all come from one billing of a person with their own band, such as
    "Gerry And The Pacemakers": splitting that credit made the group, and it connects to nothing else
    (David, 2026-12-20). One-off duets between independent acts ("Brandy & Monica") are kept.
    The dropped groups are written to data/work/dropped_islands.csv for the report."""
    parent = {}

    def find(x):
        parent.setdefault(x, x)
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    for a, b in links:
        parent[find(a)] = find(b)
    credits_of = {}
    for (a, b), ids in links.items():
        credits_of.setdefault(find(a), set()).update(song_by_id[s]["credit"] for s in ids)
    own_band_credits = {s["credit"] for s in songs if any(a["role"] == "own band" for a in s["artists"])}
    dropped_roots = {
        root for root, credits in credits_of.items() if len(credits) == 1 and credits <= own_band_credits
    }
    dropped = [(root, next(iter(credits_of[root]))) for root in sorted(dropped_roots)]
    pd.DataFrame(
        [(credit, len([x for x in parent if find(x) == root])) for root, credit in dropped],
        columns=["credit", "artists"],
    ).sort_values("credit").to_csv(config.WORK / "dropped_islands.csv", index=False)
    kept_links = {key: ids for key, ids in links.items() if find(key[0]) not in dropped_roots}
    kept_song_ids = {s for ids in kept_links.values() for s in ids}
    return kept_links, [s for s in songs if s["id"] in kept_song_ids]


def billed_names(artist_id, song_ids, song_by_id):
    counts = {}
    for sid in song_ids:
        for a in song_by_id[sid]["artists"]:
            if a["id"] == artist_id:
                counts[a["billed"]] = counts.get(a["billed"], 0) + 1
    return sorted(counts, key=lambda name: (-counts[name], name))


def build(n=None):
    n = n or config.top_n()
    rows = pd.read_csv(config.WORK / f"credit_artists_top{n}.csv", keep_default_na=False)
    aliases = pd.read_csv(config.CURATED / "aliases.csv", keep_default_na=False)
    display = dict(zip(aliases["artist_id"], aliases["display_name"]))
    display.update(load_overrides("display"))
    name_to_id = dict(zip(aliases["name"], aliases["artist_id"]))
    # Credits that list alternate versions ("X Featuring A Or B"): link only acts on the same version.
    version_groups = {
        credit: [[name_to_id[name] for name in group.split(";")] for group in value.split("|")]
        for credit, value in load_overrides("groups").items()
    }
    catalog = pd.read_csv(catalog_path(n), keep_default_na=False).set_index("credit")

    # One artist once per credit, in billing order, keeping the first role.
    rows = rows.sort_values(["credit", "position"]).drop_duplicates(["credit", "artist_id"])
    by_credit = {credit: list(zip(g["artist_id"], g["role"])) for credit, g in rows.groupby("credit", sort=True)}
    # The name each artist was billed under on each credit, shown with the song for context.
    billed_as = {(c, a): name for c, a, name in zip(rows["credit"], rows["artist_id"], rows["artist"])}

    songs, links = [], {}
    for song in pd.read_csv(catalog_path(n), keep_default_na=False).sort_values(["debut_date", "song_id"]).itertuples(index=False):
        artists = by_credit.get(song.credit, [])
        if len(artists) < 2:
            continue
        songs.append({
            "id": song.song_id,
            "title": song.title,
            "credit": song.credit,
            "debut": song.debut_date,
            "firstTopN": song.first_top_n_date,
            "peak": int(song.peak),
            "weeks": int(song.weeks_on_chart),
            "weeksTopN": int(song.weeks_in_top_n),
            "artists": [{"id": a, "role": r, "billed": billed_as[(song.credit, a)]} for a, r in artists],
        })
        if " Or " in song.credit and song.credit not in version_groups:
            sys.exit(f"credit lists alternate versions but has no `groups` override: {song.credit!r}")
        groups = version_groups.get(song.credit, [[a for a, _ in artists]])
        pairs = {tuple(sorted(p)) for group in groups for p in combinations(group, 2) if p[0] != p[1]}
        for key in sorted(pairs):
            links.setdefault(key, []).append(song.song_id)

    song_by_id = {s["id"]: s for s in songs}
    links, songs = drop_single_credit_islands(links, songs, song_by_id)
    song_by_id = {s["id"]: s for s in songs}
    collaborators, artist_songs = {}, {}
    for (a, b), ids in links.items():
        collaborators.setdefault(a, set()).add(b)
        collaborators.setdefault(b, set()).add(a)
        for x in (a, b):
            artist_songs.setdefault(x, set()).update(ids)

    table = load_artist_table(collaborators)
    nodes = []
    for artist_id in sorted(collaborators):
        dates = sorted(song_by_id[s]["debut"] for s in artist_songs[artist_id])
        info = table.loc[artist_id]
        nodes.append({
            "id": artist_id,
            "name": display.get(artist_id, artist_id),
            # Every name billed on this artist's collaborative songs, most used first.
            "billedNames": billed_names(artist_id, artist_songs[artist_id], song_by_id),
            "type": info.get("type") if isinstance(info.get("type"), str) and info.get("type") else "unknown",
            "gender": info.get("gender") if isinstance(info.get("gender"), str) and info.get("gender") else "unknown",
            "firstCollab": dates[0],
            "lastCollab": dates[-1],
            "collaborators": len(collaborators[artist_id]),
            "collabSongs": len(artist_songs[artist_id]),
        })
    link_list = [
        {"source": a, "target": b, "songs": sorted(ids, key=lambda s: (song_by_id[s]["debut"], s))}
        for (a, b), ids in sorted(links.items())
    ]
    graph = {
        "meta": {
            "topN": n,
            "chartWeeksThrough": pd.read_csv(config.HOT100_PATH, usecols=["chart_date"])["chart_date"].max(),
            "sources": [f"davidnmora/hot100 {config.HOT100_VERSION}"],
        },
        "nodes": nodes,
        "links": link_list,
        "membership": load_membership({n["id"] for n in nodes}),
        "songs": songs,
    }
    config.WEB_DATA.mkdir(parents=True, exist_ok=True)
    (config.WEB_DATA / "graph.json").write_text(json.dumps(graph, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(f"graph top {n}: {len(nodes)} artists, {len(link_list)} links, {len(songs)} collaborative songs, "
          f"{len(graph['membership'])} membership links")
    return graph


if __name__ == "__main__":
    build()
