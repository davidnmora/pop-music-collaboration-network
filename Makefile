TOP_N ?= 20
PY := .venv/bin/python -W ignore
export TOP_N

.PHONY: graph setup seed charts catalog credits review-credits artists review-aliases membership-wikidata review-membership web-data layout report check-rebuild check-motion clean-work site dev

## Rebuild the graph for TOP_N from chart data and the committed curated tables. No AI calls.
graph: charts catalog credits artists web-data layout report

setup:
	python3 -m venv .venv && .venv/bin/pip install -q -r requirements.txt
	cd web && npm ci

## Refresh data/seed/ from the sibling folders and the sheets named in .env. Run by hand only.
seed:
	$(PY) -m pipeline.seed

charts:
	$(PY) -m pipeline.charts

catalog:
	$(PY) -m pipeline.catalog

credits:
	$(PY) -m pipeline.credits

review-credits:
	$(PY) -m pipeline.credits review

artists:
	$(PY) -m pipeline.artists

review-aliases:
	$(PY) -m pipeline.artists review

## Stage 3: refresh Wikidata membership claims and the agent queue (network; run by hand when artists change).
membership-wikidata:
	$(PY) -m pipeline.membership wikidata

review-membership:
	$(PY) -m pipeline.membership review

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
	$(MAKE) -s graph > /dev/null && shasum web/public/data/graph.json web/public/data/layout.json web/public/data/layout.bin data/build/report.json data/curated/*.csv > data/work/hash1
	$(MAKE) -s graph > /dev/null && shasum web/public/data/graph.json web/public/data/layout.json web/public/data/layout.bin data/build/report.json data/curated/*.csv > data/work/hash2
	diff data/work/hash1 data/work/hash2 && echo "rebuild identical"

clean-work:
	rm -rf data/work

## Run the site locally, or build it to web/dist.
dev:
	cd web && npm run dev

site:
	cd web && npm run build
