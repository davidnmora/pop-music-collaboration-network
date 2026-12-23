TOP_N ?= 20
PY := .venv/bin/python -W ignore
export TOP_N

.PHONY: graph receive setup web-data layout report check-rebuild check-motion clean-work site dev

## Rebuild the graph for TOP_N from data/input/ (taken from the data repo by `make receive`). No AI calls, no downloads.
graph: web-data layout report

## Take data/input/ (for TOP_N) and the faces from the data repo's sibling clone (FOUNDATIONAL_DATA overrides its path).
receive:
	$(PY) -m pipeline.receive

setup:
	python3 -m venv .venv && .venv/bin/pip install -q -r requirements.txt
	cd web && npm ci

web-data:
	$(PY) -m pipeline.graph

## The fixed layout plus yearly keyframes (Node, deterministic), then the movement check.
layout:
	cd web && npm run -s layout
	cd web && node scripts/check-motion.mjs

## Per-year movement of the keyframes against the targets in PLAN.md.
check-motion:
	cd web && node scripts/check-motion.mjs --years

report:
	$(PY) -m pipeline.report

## Rebuild twice and check the outputs are byte-identical.
check-rebuild:
	$(MAKE) -s graph > /dev/null && shasum web/public/data/graph.json web/public/data/layout.json web/public/data/layout.bin data/build/report.json data/input/*.csv > data/work/hash1
	$(MAKE) -s graph > /dev/null && shasum web/public/data/graph.json web/public/data/layout.json web/public/data/layout.bin data/build/report.json data/input/*.csv > data/work/hash2
	diff data/work/hash1 data/work/hash2 && echo "rebuild identical"

clean-work:
	rm -rf data/work

## Run the site locally, or build it to web/dist.
dev:
	cd web && npm run dev

site:
	cd web && npm run build
