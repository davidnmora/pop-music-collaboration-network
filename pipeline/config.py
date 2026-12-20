"""Paths, sources and settings shared by every pipeline step."""
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

DATA = ROOT / "data"
RAW = DATA / "raw"  # downloads, not committed
WORK = DATA / "work"  # intermediate files, not committed
SEED = DATA / "seed"  # snapshots of the older tables and sheets, committed
CURATED = DATA / "curated"  # accepted answers and hand corrections, committed
QUEUE = WORK / "queue"  # unresolved items waiting for an agent
AI = CURATED / "ai"  # raw answers of each AI pass, committed
BUILD = DATA / "build"  # build report, committed
WEB_DATA = ROOT / "web" / "public" / "data"
PROMPTS = ROOT / "pipeline" / "prompts"

HOT100_MAIN_URL = "https://raw.githubusercontent.com/HipsterVizNinja/random-data/main/Music/hot-100/Hot%20100.csv"
HOT100_WEEK_URL = "https://raw.githubusercontent.com/mhollingshead/billboard-hot-100/main/date/{chart_date}.json"
HOT100_MAIN_PATH = RAW / "hot100_main.csv"
HOT100_SUPPLEMENT_PATH = RAW / "hot100_supplement.csv"
HOT100_PATH = WORK / "hot100.csv"  # main plus supplement, one row per song per week
DOWNLOAD_TIMEOUT_SECONDS = 120

FIRST_CHART_WEEK = "1958-08-04"
CHART_SIZE = 100

DEFAULT_TOP_N = 20


def top_n():
    return int(os.environ.get("TOP_N", DEFAULT_TOP_N))


def load_env():
    """Read KEY=VALUE lines from .env into os.environ, without overriding what is already set."""
    path = ROOT / ".env"
    if not path.exists():
        return
    for line in path.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip())
