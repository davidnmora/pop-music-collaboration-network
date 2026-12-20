"""Weekly Hot 100 charts, read from a pinned version of the shared hot100 repo.

github.com/davidnmora/hot100 is the single chart source for this project, pop-lyrics and
love-song-labels. It repairs the upstream data and gives each song one stable song_id. We read
one tagged version (config.HOT100_VERSION), cache the download under data/raw/, and copy it to
data/work/hot100.csv. Ties are kept as published. The step stops with an error if the result has
fewer weeks than the last build.

Output: data/work/hot100.csv with columns chart_date, chart_position, song_id, song, performer, source.
"""
import json
import sys

import pandas as pd
import requests

from pipeline import config

COLUMNS = ["chart_date", "chart_position", "song_id", "song", "performer", "source"]


def download(force=False):
    config.RAW.mkdir(parents=True, exist_ok=True)
    if config.HOT100_RAW_PATH.exists() and not force:
        return
    print(f"downloading hot100 {config.HOT100_VERSION} ...")
    response = requests.get(config.HOT100_URL, timeout=config.DOWNLOAD_TIMEOUT_SECONDS)
    if response.status_code == 404:
        sys.exit("hot100 file not found at " + config.HOT100_URL)
    response.raise_for_status()
    config.HOT100_RAW_PATH.write_bytes(response.content)


def build(force=False):
    download(force=force)
    hot100 = pd.read_csv(config.HOT100_RAW_PATH, keep_default_na=False)
    missing = set(COLUMNS) - set(hot100.columns)
    if missing:
        sys.exit(f"hot100 file lacks columns: {sorted(missing)}")
    hot100 = hot100[COLUMNS].sort_values(["chart_date", "chart_position"], ignore_index=True)
    weeks = hot100["chart_date"].nunique()
    previous = _previous_week_count()
    if previous and weeks < previous:
        sys.exit(f"chart weeks fell from {previous} to {weeks}; stopping")
    config.WORK.mkdir(parents=True, exist_ok=True)
    hot100.to_csv(config.HOT100_PATH, index=False)
    print(
        f"chart weeks: {weeks} ({hot100['chart_date'].min()} to {hot100['chart_date'].max()}); "
        f"from {config.HOT100_VERSION}"
    )
    return hot100


def _previous_week_count():
    path = config.BUILD / "report.json"
    if not path.exists():
        return None
    return json.loads(path.read_text()).get("counts", {}).get("chart_weeks")


if __name__ == "__main__":
    build(force="--force" in sys.argv)
