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

HOT100_VERSION = "v2026.12.19"  # tag of github.com/davidnmora/hot100; bump to pick up new weeks
HOT100_URL = f"https://raw.githubusercontent.com/davidnmora/hot100/{HOT100_VERSION}/data/hot100.csv"
HOT100_RAW_PATH = RAW / f"hot100_{HOT100_VERSION}.csv"
HOT100_PATH = WORK / "hot100.csv"  # one row per position per week, with song_id
DOWNLOAD_TIMEOUT_SECONDS = 120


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
