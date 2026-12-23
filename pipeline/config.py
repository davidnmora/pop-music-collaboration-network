"""Paths and settings shared by every pipeline step."""
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

DATA = ROOT / "data"
INPUT = DATA / "input"  # who is on each song, artists and membership; taken from the private data repo (receive.py), committed
WORK = DATA / "work"  # intermediate files, not committed
BUILD = DATA / "build"  # build report, committed
WEB_DATA = ROOT / "web" / "public" / "data"

DEFAULT_TOP_N = 20


def top_n():
    return int(os.environ.get("TOP_N", DEFAULT_TOP_N))


def catalog_path(n):
    return INPUT / f"catalog_top{n}.csv"


def credits_path(n):
    return INPUT / f"credits_top{n}.csv"


def credit_artists_path(n):
    return INPUT / f"credit_artists_top{n}.csv"


def song_credits_path(n):
    return INPUT / f"song_credits_top{n}.csv"
