"""One row per song and credit that peaked at or above Top N.

A song is a title plus a credit. The sources spell some songs more than one way (case,
punctuation, spacing around "Featuring" or "&"), so rows are grouped on title and credit with
case, spacing and punctuation removed, and each group takes its most charted spelling.
Two billings of one song, such as an original and a remix with a guest, have different credits
and stay separate.

All dates and counts are recomputed from the chart weeks:
debut (first week anywhere on the Hot 100), first week in the Top N, peak, weeks on chart,
weeks in the Top N.

Output: data/work/catalog_top{N}.csv
"""
import re

import pandas as pd

from pipeline import config


def squash(value):
    return re.sub(r"[^a-z0-9]+", "", str(value).lower())


# Some recent rows drop the spaces around a joining word: "DrakeFeaturing21 Savage", "ShakiraXBurna Boy".
GLUED_JOIN = re.compile(r"(?<=[a-z0-9.])(Featuring|With|X)(?=[A-Z0-9])")


GLUED_NAMES = ("BoyWithUke",)  # real names that look glued


def clean_credit(performer):
    text = str(performer)
    if not any(name in text for name in GLUED_NAMES):
        text = GLUED_JOIN.sub(r" \1 ", text)
    # "Drake&Sexyy Red" -> "Drake & Sexyy Red", but not "Y&T" or "(r&b)"
    text = re.sub(r"(?<=\w\w)\s*&\s*(?=\w)|(?<=\w)\s*&\s*(?=\w\w)", " & ", text)
    text = re.sub(r",(?=[^\W\d])", ", ", text)
    return re.sub(r"\s+", " ", text).strip()


def song_key(song, performer):
    return f"{squash(song)}|{squash(performer)}"


def catalog_path(n):
    return config.WORK / f"catalog_top{n}.csv"


def build(n=None):
    n = n or config.top_n()
    weeks = pd.read_csv(config.HOT100_PATH)
    weeks = weeks.assign(performer=weeks["performer"].map(clean_credit))
    weeks = weeks.assign(song_key=[song_key(s, p) for s, p in zip(weeks["song"], weeks["performer"])])
    spelling = (
        weeks.groupby(["song_key", "song", "performer"]).size().rename("weeks").reset_index()
        .sort_values(["song_key", "weeks", "song", "performer"], ascending=[True, False, True, True])
        .drop_duplicates("song_key")
        .set_index("song_key")
    )
    in_top = weeks["chart_position"] <= n
    per_song = weeks.groupby("song_key").agg(
        debut_date=("chart_date", "min"),
        peak=("chart_position", "min"),
        weeks_on_chart=("chart_date", "nunique"),
    )
    top = weeks.loc[in_top].groupby("song_key").agg(
        first_top_n_date=("chart_date", "min"),
        weeks_in_top_n=("chart_date", "nunique"),
    )
    catalog = (
        per_song.join(top, how="inner")
        .join(spelling[["song", "performer"]])
        .reset_index()
        .rename(columns={"song": "title", "performer": "credit"})
    )
    catalog = catalog[
        ["song_key", "title", "credit", "debut_date", "first_top_n_date", "peak", "weeks_on_chart", "weeks_in_top_n"]
    ].sort_values(["debut_date", "song_key"], ignore_index=True)
    catalog.to_csv(catalog_path(n), index=False)
    print(f"catalog top {n}: {len(catalog)} songs, {catalog['credit'].nunique()} distinct credits")
    return catalog


if __name__ == "__main__":
    build()
