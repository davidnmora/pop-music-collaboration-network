"""Take this repo's input files from a sibling clone of the data repo (foundational-billboard-hits-data).

  python -m pipeline.receive          both steps
  python -m pipeline.receive input    data/input/, for TOP_N
  python -m pipeline.receive faces    web/public/faces/ and web/public/data/faces.json

The clone is ../foundational-billboard-hits-data unless FOUNDATIONAL_DATA points elsewhere. Only its files are read; none
of its code is run or imported. artists/data/work/ there is not committed: run `make artists` there first.

Inputs: artists.csv gets three added columns: `chart_points` (sum over every Hot 100 week of 101 - position, for every
Top N song the artist is credited on; a popularity measure), `chart_year` (the year those points centre on) and
`short_name` (an optional, instantly recognisable short form such as Elvis or MJ). aliases.csv gets the display
overrides applied (e.g. ye -> Kanye West), so nothing else here needs the overrides.

Faces: every face with a manifest row, whether or not the artist is in the graph, as a 256 px WebP. A face is only ever
added (written once, atomically), never re-encoded, overwritten or removed.
"""
import csv
import json
import os
import shutil
import sys
from pathlib import Path

import pandas as pd

from pipeline import config

SOURCE = Path(os.environ.get("FOUNDATIONAL_DATA") or config.ROOT.parent / "foundational-billboard-hits-data").resolve()
SOURCE_LABEL = "davidnmora/foundational-billboard-hits-data charts/"  # recorded in graph.json meta

PUBLIC = config.ROOT / "web" / "public"
OUT_FACES = PUBLIC / "faces"
OUT_FACES_JSON = config.WEB_DATA / "faces.json"

WEB_SIZE = 256
WEBP_QUALITY = 82
FACE_WIDTH = 0.30  # face box width and eye line height in the source crops, as fractions of the image
EYE_LINE = 0.42
CREDIT_FIELDS = {"name": "name", "source": "source", "url": "source_url", "license": "license", "author": "author"}


def require(paths):
    """Stop before writing anything if the data repo lacks a file."""
    if not SOURCE.is_dir():
        sys.exit(f"Data repo not found at {SOURCE}. Clone it there, or set FOUNDATIONAL_DATA to its path.")
    missing = [p for p in paths if not p.exists()]
    if missing:
        listed = "\n".join(f"  {p}" for p in missing)
        sys.exit(f"Missing in the data repo:\n{listed}\n"
                 f"artists/data/work/ is not committed there: run `make artists` in {SOURCE} (with the same TOP_N).")


def chart_points(weeks, song_artists):
    """Per artist_id: `chart_points`, the sum over all chart weeks of (101 - position) over the Top N songs the artist
    is credited on, and `chart_year`, the year those points centre on (points-weighted mean, rounded)."""
    pts = 101 - weeks["chart_position"]
    weeks = weeks.assign(pts=pts, wy=pts * weeks["chart_date"].str[:4].astype(int))
    per_song = weeks.groupby("song_id")[["pts", "wy"]].sum()
    pairs = song_artists.drop_duplicates(["song_id", "artist_id"])
    per_artist = pairs[["artist_id", "song_id"]].join(per_song, on="song_id").fillna(0).groupby("artist_id")[["pts", "wy"]].sum()
    return pd.DataFrame({
        "chart_points": per_artist["pts"].astype(int),
        "chart_year": (per_artist["wy"] / per_artist["pts"].where(per_artist["pts"] > 0)).round().astype("Int64"),
    })


def read(path):
    return pd.read_csv(path, keep_default_na=False)


def receive_input():
    n = config.top_n()
    data = SOURCE / "artists" / "data"
    work, curated = data / "work", data / "curated"
    hot100 = SOURCE / "charts" / "data" / "hot100.csv"
    song_artists = data / "build" / f"song_artists_top{n}.csv"
    as_is = [work / p(n).name for p in (config.catalog_path, config.song_credits_path,
                                         config.credits_path, config.credit_artists_path)]
    as_is += [curated / "membership.csv", curated / "membership_scope.csv"]
    tables = [curated / name for name in ("artists.csv", "short_names.csv", "aliases.csv")]
    require(as_is + tables + [hot100, song_artists])

    config.INPUT.mkdir(parents=True, exist_ok=True)
    for source in as_is:
        shutil.copyfile(source, config.INPUT / source.name)

    weeks = pd.read_csv(hot100, usecols=["song_id", "chart_date", "chart_position", "source"],
                        keep_default_na=False, na_values={"chart_position": [""]})
    points = chart_points(weeks, read(song_artists))
    short = read(curated / "short_names.csv").set_index("artist_id")["short_name"]
    artists = read(curated / "artists.csv")
    artists["chart_points"] = artists["artist_id"].map(points["chart_points"]).fillna(0).astype(int)
    artists["chart_year"] = artists["artist_id"].map(points["chart_year"]).astype("Int64")
    artists["short_name"] = artists["artist_id"].map(short).fillna("")
    artists.to_csv(config.INPUT / "artists.csv", index=False)

    display = {}
    overrides = curated / "overrides.csv"
    if overrides.exists():
        rows = pd.read_csv(overrides, dtype=str, keep_default_na=False)
        rows = rows[rows["kind"] == "display"]
        display = dict(zip(rows["key"], rows["value"]))
    aliases = read(curated / "aliases.csv")
    aliases["display_name"] = [display.get(i, d) for i, d in zip(aliases["artist_id"], aliases["display_name"])]
    aliases.to_csv(config.INPUT / "aliases.csv", index=False)

    chart_weeks = weeks[["chart_date", "source"]].drop_duplicates().sort_values(["chart_date", "source"])
    chart_weeks.to_csv(config.INPUT / "chart_weeks.csv", index=False)
    meta = {"top_n": n, "sources": [f"{SOURCE_LABEL} (through {weeks['chart_date'].max()})"]}
    (config.INPUT / "meta.json").write_text(json.dumps(meta, indent=2) + "\n")
    print(f"inputs for top {n} received from {SOURCE}")


def receive_faces():
    from PIL import Image  # only this step needs it

    images = SOURCE / "images"
    require([images / "manifest.csv", images / "faces"])
    with open(images / "manifest.csv", newline="", encoding="utf-8") as f:
        rows = {r["artist_id"]: r for r in csv.DictReader(f)}

    OUT_FACES.mkdir(parents=True, exist_ok=True)
    OUT_FACES_JSON.parent.mkdir(parents=True, exist_ok=True)

    faces, total = {}, 0
    for png in sorted((images / "faces").glob("*.png")):
        aid = png.stem
        row = rows.get(aid)
        if row is None:
            print(f"skip {aid}: no manifest row")
            continue
        out = OUT_FACES / f"{aid}.webp"
        if not out.exists():
            try:
                with Image.open(png) as im:
                    im = im.convert("RGBA").resize((WEB_SIZE, WEB_SIZE), Image.LANCZOS)
            except Exception as e:  # folder may be mid-rebuild
                print(f"skip {aid}: cannot open ({e})")
                continue
            tmp = out.with_suffix(".tmp")
            im.save(tmp, "WEBP", quality=WEBP_QUALITY, alpha_quality=100, method=6, exact=True)
            tmp.replace(out)
        total += out.stat().st_size
        faces[aid] = {k: row[v] for k, v in CREDIT_FIELDS.items()}

    doc = {"size": WEB_SIZE, "faceWidth": FACE_WIDTH, "eyeLine": EYE_LINE, "faces": faces}
    OUT_FACES_JSON.write_text(json.dumps(doc, indent=1, sort_keys=True, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"received {len(faces)} faces, {total / 1024:.0f} KB in {OUT_FACES}")


if __name__ == "__main__":
    steps = {"input": receive_input, "faces": receive_faces}
    chosen = sys.argv[1:] or list(steps)
    if any(s not in steps for s in chosen):
        sys.exit("usage: python -m pipeline.receive [input] [faces]")
    for s in chosen:
        steps[s]()
