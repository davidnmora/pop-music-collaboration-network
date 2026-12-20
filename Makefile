TOP_N ?= 20
PY := .venv/bin/python -W ignore
export TOP_N

.PHONY: graph setup seed charts catalog credits review-credits artists review-aliases web-data report check-rebuild clean-work

## Rebuild the graph for TOP_N from chart data and the committed curated tables. No AI calls.
graph: charts catalog credits artists web-data report

setup:
	python3 -m venv .venv && .venv/bin/pip install -q -r requirements.txt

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

web-data:
	$(PY) -m pipeline.graph

report:
	$(PY) -m pipeline.report

## Rebuild twice and check the outputs are byte-identical.
check-rebuild:
	$(MAKE) -s graph > /dev/null && shasum web/public/data/graph.json data/build/report.json data/curated/*.csv > data/work/hash1
	$(MAKE) -s graph > /dev/null && shasum web/public/data/graph.json data/build/report.json data/curated/*.csv > data/work/hash2
	diff data/work/hash1 data/work/hash2 && echo "rebuild identical"

clean-work:
	rm -rf data/work
