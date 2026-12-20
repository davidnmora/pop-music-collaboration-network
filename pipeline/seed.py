"""Snapshot the older tables and hand-fix sheets into data/seed/.

Run once by hand (`make seed`); the build reads only the snapshots. The sibling folders are
read-only sources, and the sheet addresses come from .env because this repo is public.
Without .env the sheet snapshots already committed are kept.
"""
import os
import shutil
import sys

import requests

from pipeline import config

SIBLINGS = config.ROOT.parent
EXPLORATION = SIBLINGS / "billboard-lyric-exploration" / "data"

FILES = {
    # GPT-4 credit splits through Sep 2023, before any merging or hand fixes
    "splits_gpt4_2023.csv": EXPLORATION / "22.3-OUTPUT-gpt4-performer-to-performer-list-str-dicitonary-through-sep-2023.csv",
    # The same after substring merges and the split-fix sheet, with type and gender codes
    "splits_fixed_2023.csv": EXPLORATION / "22.5-OUTPUT-2-corrected-name-splits-with_type_and_gender-SEP-2023-UPDATE.csv",
    # Artist to type and gender
    "gender_2023.csv": EXPLORATION / "22.5-OUTPUT-1-gender-lookup-table-SEP-2023-UPDATE.csv",
    # Newer credits split by hand
    "splits_newer.csv": SIBLINGS / "love-song-labels" / "inputs" / "performer_lists_new.csv",
}

SHEETS = {
    "sheet_merges.csv": "SHEET_MERGES_URL",  # final_name_to_use, name_1..name_4
    "sheet_unknown_gender.csv": "SHEET_UNKNOWN_GENDER_URL",  # performer, type, gender, correct_name, drop_it
    "sheet_split_fixes.csv": "SHEET_SPLIT_FIXES_URL",  # split_part_1, split_part_2, replace_with_this, type, gender
}


def run():
    config.SEED.mkdir(parents=True, exist_ok=True)
    for name, source in FILES.items():
        if not source.exists():
            sys.exit(f"seed source missing: {source}")
        shutil.copyfile(source, config.SEED / name)
        print(f"copied {name}")
    config.load_env()
    for name, env_key in SHEETS.items():
        url = os.environ.get(env_key)
        if not url:
            print(f"{env_key} not set; keeping committed {name}")
            continue
        response = requests.get(url, timeout=config.DOWNLOAD_TIMEOUT_SECONDS)
        response.raise_for_status()
        (config.SEED / name).write_bytes(response.content)
        print(f"fetched {name}")


if __name__ == "__main__":
    run()
