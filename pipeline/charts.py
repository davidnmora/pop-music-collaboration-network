"""Weekly Hot 100 charts from two sources, checked and joined into one file.

The main source (HipsterVizNinja) is one CSV of every week, updated a few times a year. It has
faults: a missing week (2024-05-04), weeks with 99 rows, and from 2025-07-26 some weeks listed
twice under two id formats. The second source (mhollingshead) has one JSON file per week,
crawled daily from billboard.com.

For each expected week we use the main source when, after removing duplicate rows, it holds
exactly positions 1 to 100. Otherwise the week comes from the second source. Weeks after the
main source's last week also come from the second source. The step stops with an error if a
week is missing from both, or if the result has fewer weeks than the last build.

Output: data/work/hot100.csv with columns chart_date, chart_position, song, performer, source.
"""
import json
import sys
from datetime import date, timedelta

import pandas as pd
import requests

from pipeline import config

WEEKS_DIR = config.RAW / "weeks"
COLUMNS = ["chart_date", "chart_position", "song", "performer", "source"]
DATE_TOLERANCE_DAYS = 3
MIN_POSITIONS = 97  # a week with fewer filled positions in both sources stops the build  # the two sources date the earliest weeks a few days apart


def _get(url):
    response = requests.get(url, timeout=config.DOWNLOAD_TIMEOUT_SECONDS)
    if response.status_code == 404:
        return None
    response.raise_for_status()
    return response.content


def download_main(force=False):
    config.RAW.mkdir(parents=True, exist_ok=True)
    if config.HOT100_MAIN_PATH.exists() and not force:
        return
    print("downloading main Hot 100 file ...")
    content = _get(config.HOT100_MAIN_URL)
    if content is None:
        sys.exit("main Hot 100 file not found at " + config.HOT100_MAIN_URL)
    config.HOT100_MAIN_PATH.write_bytes(content)


def second_source_dates(force=False):
    path = config.RAW / "valid_dates.json"
    if force or not path.exists():
        url = config.HOT100_WEEK_URL.rsplit("/date/", 1)[0] + "/valid_dates.json"
        path.write_bytes(_get(url))
    return json.loads(path.read_text())


def second_source_week(chart_date):
    """One week from the second source as a DataFrame, cached under data/raw/weeks/; None if absent."""
    WEEKS_DIR.mkdir(parents=True, exist_ok=True)
    path = WEEKS_DIR / f"{chart_date}.json"
    if not path.exists():
        content = _get(config.HOT100_WEEK_URL.format(chart_date=chart_date))
        if content is None:
            return None
        path.write_bytes(content)
    rows = json.loads(path.read_text())["data"]
    return pd.DataFrame(
        [(row["this_week"], row["song"], row["artist"]) for row in rows],
        columns=["chart_position", "song", "performer"],
    )


def _coverage(week_df):
    """How many of the positions 1 to 100 the week holds."""
    if week_df is None:
        return 0
    return week_df["chart_position"].isin(range(1, config.CHART_SIZE + 1)).groupby(week_df["chart_position"]).any().sum()


def _is_complete(week_df):
    """Each position from 1 to 100 exactly once."""
    return sorted(week_df["chart_position"]) == list(range(1, config.CHART_SIZE + 1))


def _nearest(dates, target):
    target_day = date.fromisoformat(target)
    best = min(dates, key=lambda value: abs((date.fromisoformat(value) - target_day).days))
    if abs((date.fromisoformat(best) - target_day).days) > DATE_TOLERANCE_DAYS:
        return None
    return best


def build(force=False):
    download_main(force=force)
    other_dates = second_source_dates(force=force)
    main = pd.read_csv(config.HOT100_MAIN_PATH, usecols=["chart_date", "chart_position", "song", "performer"])
    # Duplicate rows of one week share position, title and performer once case is ignored.
    main = main.assign(_k=main["song"].str.lower() + "|" + main["performer"].str.lower())
    main = main.drop_duplicates(["chart_date", "chart_position", "_k"]).drop(columns="_k")
    by_week = dict(tuple(main.groupby("chart_date")))

    first = date.fromisoformat(min(by_week))
    last_main = date.fromisoformat(max(by_week))
    last_other = date.fromisoformat(other_dates[-1])
    frames, repaired, extended, imperfect = [], [], [], []
    day = first
    while day <= max(last_main, last_other):
        key = day.isoformat()
        main_week = by_week.get(key)
        if main_week is not None and _is_complete(main_week):
            frames.append(main_week.assign(source="main"))
            day += timedelta(days=7)
            continue
        # Main week is missing or flawed: take whichever source covers more positions, main on a tie.
        other_key = _nearest(other_dates, key)
        other_week = second_source_week(other_key) if other_key else None
        use_other = _coverage(other_week) > _coverage(main_week)
        week, source = (other_week, "second") if use_other else (main_week, "main")
        if _coverage(week) < MIN_POSITIONS:
            sys.exit(f"chart week {key} is missing or incomplete in both sources")
        if not _is_complete(week):
            imperfect.append(key)
        if use_other:
            (extended if day > last_main else repaired).append(key)
        frames.append(week.assign(chart_date=key, source=source))
        day += timedelta(days=7)

    hot100 = pd.concat(frames, ignore_index=True)[COLUMNS].sort_values(["chart_date", "chart_position"], ignore_index=True)
    weeks = hot100["chart_date"].nunique()
    previous = _previous_week_count()
    if previous and weeks < previous:
        sys.exit(f"chart weeks fell from {previous} to {weeks}; stopping")
    config.WORK.mkdir(parents=True, exist_ok=True)
    hot100.to_csv(config.HOT100_PATH, index=False)
    print(
        f"chart weeks: {weeks} ({hot100['chart_date'].min()} to {hot100['chart_date'].max()}); "
        f"repaired from second source: {len(repaired)}; added after main source: {len(extended)}; "
        f"weeks with ties or gaps in both sources: {len(imperfect)}"
    )
    return hot100


def _previous_week_count():
    path = config.BUILD / "report.json"
    if not path.exists():
        return None
    return json.loads(path.read_text()).get("counts", {}).get("chart_weeks")


if __name__ == "__main__":
    build(force="--force" in sys.argv)
