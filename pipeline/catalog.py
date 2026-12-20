"""One row per song and credit that peaked at or above Top N.

A song is identified by the song_id of the shared hot100 repo (title plus performer with case,
spacing and punctuation removed). Billings of one song can be spelled several ways, so each song
takes its most charted spelling, with the credit cleaned.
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


def catalog_path(n):
    return config.WORK / f"catalog_top{n}.csv"


def build(n=None):
    n = n or config.top_n()
    weeks = pd.read_csv(config.HOT100_PATH, keep_default_na=False)
    weeks = weeks.assign(performer=weeks["performer"].map(clean_credit))
    spelling = (
        weeks.groupby(["song_id", "song", "performer"]).size().rename("weeks").reset_index()
        .sort_values(["song_id", "weeks", "song", "performer"], ascending=[True, False, True, True])
        .drop_duplicates("song_id")
        .set_index("song_id")
    )
    in_top = weeks["chart_position"] <= n
    per_song = weeks.groupby("song_id").agg(
        debut_date=("chart_date", "min"),
        peak=("chart_position", "min"),
        weeks_on_chart=("chart_date", "nunique"),
    )
    top = weeks.loc[in_top].groupby("song_id").agg(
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
        ["song_id", "title", "credit", "debut_date", "first_top_n_date", "peak", "weeks_on_chart", "weeks_in_top_n"]
    ].sort_values(["debut_date", "song_id"], ignore_index=True)
    catalog.to_csv(catalog_path(n), index=False)
    print(f"catalog top {n}: {len(catalog)} songs, {catalog['credit'].nunique()} distinct credits")
    return catalog


if __name__ == "__main__":
    build()
