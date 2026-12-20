"""Cut a queue file into batches for agents, and join their answers back.

  python -m pipeline.batches split <queue.jsonl> <name> <size> [shuffle_seed]
      writes data/work/queue/batches/<name>_<k>.jsonl
  python -m pipeline.batches join <name> <output.jsonl>
      joins data/work/queue/answers/<name>_<k>.jsonl into one file, checking every queued item is answered

Pass two should use a different shuffle seed so no batch is the same as in pass one.
"""
import json
import random
import sys

from pipeline import config

BATCHES = config.QUEUE / "batches"
ANSWERS = config.QUEUE / "answers"


def _read(path):
    return [json.loads(line) for line in path.read_text().splitlines() if line.strip()]


def split(queue_path, name, size, seed=None):
    items = _read(config.ROOT / queue_path)
    if seed is not None:
        random.Random(int(seed)).shuffle(items)
    BATCHES.mkdir(parents=True, exist_ok=True)
    ANSWERS.mkdir(parents=True, exist_ok=True)
    for old in BATCHES.glob(f"{name}_*.jsonl"):
        old.unlink()
    count = 0
    for k, start in enumerate(range(0, len(items), int(size)), start=1):
        with (BATCHES / f"{name}_{k}.jsonl").open("w") as fh:
            for item in items[start:start + int(size)]:
                fh.write(json.dumps(item, ensure_ascii=False) + "\n")
        count = k
    print(f"{len(items)} items in {count} batches: {BATCHES.relative_to(config.ROOT)}/{name}_1..{count}.jsonl")


def join(name, output_path, key="credit"):
    out, missing = [], []
    for batch in sorted(BATCHES.glob(f"{name}_*.jsonl")):
        asked = [item[key] for item in _read(batch)]
        answer_path = ANSWERS / batch.name
        answers = {a[key]: a for a in _read(answer_path)} if answer_path.exists() else {}
        missing += [k for k in asked if k not in answers]
        out += [answers[k] for k in asked if k in answers]
    if missing:
        sys.exit(f"{len(missing)} items have no answer, e.g. {missing[:5]}")
    path = config.ROOT / output_path
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w") as fh:
        for item in sorted(out, key=lambda a: a[key]):
            fh.write(json.dumps(item, ensure_ascii=False) + "\n")
    print(f"joined {len(out)} answers into {output_path}")


if __name__ == "__main__":
    command, *args = sys.argv[1:]
    {"split": split, "join": join}[command](*args)
