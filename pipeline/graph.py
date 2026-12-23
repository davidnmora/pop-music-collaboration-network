"""Build the collaboration graph and write the file the site loads.

A link joins every two artists on one credit. A song billed under several credits (a remix that adds a guest) has
the union of their artists and links. Artists with no link are dropped. Link dates come from the song's debut: its
first week anywhere on the Hot 100, or, for a song first billed to one act alone, the first week of a billing that
names two or more; the first Top N week is kept too. An artist's hit dates are the first week they were billed on it.

A song's `title` and `credit` in graph.json are the text to show (the catalog's `song_display` and `credit_display`,
else `song` and `credit`); `credit` in the inputs stays the join key.

Output: web/public/data/graph.json, and data/work/graph_top{N}_*.csv for the report.
The file holds no build time, so the same inputs give the same bytes.
"""
import json
import sys
from itertools import combinations

import pandas as pd

from pipeline import config
from pipeline.config import catalog_path, credit_artists_path, song_credits_path

ARTISTS_PATH = config.INPUT / "artists.csv"


def load_artist_table(ids):
    """artists.csv rows for these ids; unknown type and gender where missing."""
    if ARTISTS_PATH.exists():
        table = pd.read_csv(ARTISTS_PATH, keep_default_na=False).set_index("artist_id")
    else:
        table = pd.DataFrame(columns=["name", "type", "gender", "source", "source_link"])
    return table.reindex(sorted(ids))


def drop_single_credit_islands(links, songs, song_by_id):
    """Drop every connected group whose links all come from one billing of a person with their own band, such as
    "Gerry And The Pacemakers": splitting that credit made the group, and it connects to nothing else.
    One-off duets between independent acts ("Brandy & Monica") are kept.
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
    config.WORK.mkdir(parents=True, exist_ok=True)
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


def load_membership(node_ids):
    """Accepted membership links between artists in the graph. Stops if the graph has artists the membership
    check never saw."""
    if not (config.INPUT / "membership.csv").exists():
        return []
    scope = set(pd.read_csv(config.INPUT / "membership_scope.csv", keep_default_na=False)["artist_id"])
    unchecked = sorted(set(node_ids) - scope)
    if unchecked:
        sys.exit(f"{len(unchecked)} artists were never checked for membership, e.g. {unchecked[:5]}.\n"
                 f"Refresh membership in the private data repo (artists/): run `make artists` there, then `make receive` here.")
    table = pd.read_csv(config.INPUT / "membership.csv", keep_default_na=False, dtype=str)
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


def build(n=None):
    n = n or config.top_n()
    rows = pd.read_csv(credit_artists_path(n), keep_default_na=False)
    aliases = pd.read_csv(config.INPUT / "aliases.csv", keep_default_na=False)
    display = dict(zip(aliases["artist_id"], aliases["display_name"]))

    # Credits that list alternate versions ("X Featuring A Or B") have version 1, 2, ... per artist row (0 = a single
    # version): link only artists on the same version. Artists on no version of such a credit get no links.
    rows = rows.sort_values(["credit", "position", "version"])
    versions = {}
    for credit, artist_id, version in zip(rows["credit"], rows["artist_id"], rows["version"]):
        versions.setdefault(credit, {}).setdefault(version, []).append(artist_id)
    # One artist once per credit, in billing order, keeping the first role.
    rows = rows.drop_duplicates(["credit", "artist_id"])
    by_credit = {credit: list(zip(g["artist_id"], g["role"])) for credit, g in rows.groupby("credit", sort=True)}
    # The name each artist was billed under on each credit, shown with the song for context.
    billed_as = {(c, a): name for c, a, name in zip(rows["credit"], rows["artist_id"], rows["artist"])}

    # Every billing of each song, the catalog credit first, then by first week.
    billings = pd.read_csv(song_credits_path(n), keep_default_na=False).sort_values(["song_id", "first_week", "credit"])
    billings_of = {sid: list(zip(g["credit"], g["first_week"])) for sid, g in billings.groupby("song_id", sort=False)}

    songs, links, hits = [], {}, {}
    catalog = pd.read_csv(catalog_path(n), keep_default_na=False)
    shown = {s: (t, c) for s, t, c in zip(catalog["song_id"], catalog.get("song_display", catalog["song"]),
                                         catalog.get("credit_display", catalog["credit"]))}
    for song in catalog.sort_values(["chart_debut", "song_id"]).itertuples(index=False):
        own = billings_of[song.song_id]
        credits = sorted(own, key=lambda b: b[0] != song.credit)
        artists, billed, first_billed, pairs, debut, linked_by = [], {}, {}, set(), None, None
        for credit, first_week in credits:
            for a, r in by_credit.get(credit, []):
                if a not in billed:
                    artists.append((a, r))
                    billed[a] = billed_as[(credit, a)]
                first_billed[a] = min(first_billed.get(a, first_week), first_week)
            by_version = versions.get(credit, {})
            if " Or " in credit and set(by_version) <= {0} and len(by_credit.get(credit, [])) > 1:
                sys.exit(f"credit lists alternate versions but has no versions in credit_artists: {credit!r}")
            groups = [ids for version, ids in sorted(by_version.items()) if version] or [by_version.get(0, [])]
            credit_pairs = {tuple(sorted(p)) for group in groups for p in combinations(group, 2) if p[0] != p[1]}
            if credit_pairs:
                debut = min(debut or first_week, first_week)
                linked_by = linked_by or credit
            pairs |= credit_pairs
        # Every Top N hit counts toward an artist's hits, solo ones included.
        for a, _ in artists:
            hits.setdefault(a, []).append(first_billed[a])
        if not pairs:
            continue
        songs.append({
            "id": song.song_id,
            "title": song.song,
            "credit": linked_by,  # the first billing with links, for the island check; replaced by the shown credit below
            "debut": debut,
            "firstTopN": getattr(song, f"first_top{n}_date"),
            "peak": int(song.peak_position),
            "weeks": int(song.weeks_on_chart),
            "weeksTopN": int(getattr(song, f"weeks_top{n}")),
            "artists": [{"id": a, "role": r, "billed": billed[a]} for a, r in artists],
        })
        for key in sorted(pairs):
            links.setdefault(key, []).append(song.song_id)

    song_by_id = {s["id"]: s for s in songs}
    links, songs = drop_single_credit_islands(links, songs, song_by_id)
    for s in songs:
        s["title"], s["credit"] = shown[s["id"]]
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
            # Debut dates of all the artist's Top N hits, solo ones included, ascending.
            "hits": sorted(hits.get(artist_id, [])),
            # Popularity on the whole Hot 100 (not only collaborations), and an optional short label such as "Elvis".
            "points": int(info["chart_points"]) if pd.notna(info.get("chart_points")) else 0,
            "short": info["short_name"] if isinstance(info.get("short_name"), str) else "",
            "chartYear": int(info["chart_year"]) if pd.notna(info.get("chart_year")) else None,
        })
    link_list = [
        {"source": a, "target": b, "songs": sorted(ids, key=lambda s: (song_by_id[s]["debut"], s))}
        for (a, b), ids in sorted(links.items())
    ]
    graph = {
        "meta": {
            "topN": n,
            "chartWeeksThrough": pd.read_csv(config.INPUT / "chart_weeks.csv")["chart_date"].max(),
            "sources": json.loads((config.INPUT / "meta.json").read_text())["sources"],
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
