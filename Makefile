# Shelter Desk. Every target runs offline after setup.
PY ?= python3
VENV = .venv
VPY = $(VENV)/bin/python

.PHONY: vectors demo setup test test-app bench bench-quick reviews data store mcp-check

demo:            ## Open the browser app (no install needed): http://localhost:8000/app/
	@echo "Open http://localhost:8000/app/  (Ctrl+C to stop)"
	$(PY) -m http.server 8000

setup:           ## Python env for the benchmark and tests
	$(PY) -m venv $(VENV) && $(VPY) -m pip install -q -r requirements.txt

test: setup      ## Core-path tests (about 30 s)
	$(VPY) -I -m pytest -q tests

test-app:        ## Headless-browser test of the app (needs Chrome and `npm install`)
	node tests/smoke_app.mjs $(CHROME)

bench-quick: setup
	$(VPY) -I bench/run.py --quick

bench: setup     ## Full benchmark: 5 test seeds x 1,500 households (about 40 min)
	$(VPY) -I bench/seeds.py

reviews: setup   ## How many reviews a desk worker needs, with and without the graph
	$(VPY) -I bench/reviews.py

data: setup      ## Rebuild data/demo.json
	$(VPY) -I tools/make_demo.py
	node tools/build_vectors.mjs

store: setup     ## Write the matched demo graph to one Relate file, data/shelterdesk.rl
	$(VPY) -I tools/build_store.py

mcp-check:       ## Query data/shelterdesk.rl over MCP, read-only (needs the Relate CLI on PATH)
	RELATE_TELEMETRY=0 $(PY) -I tools/mcp_check.py $(RELATE)

vectors:         ## Precompute demo description vectors (data/demo_vectors.bin) after changing data/demo.json
	node tools/build_vectors.mjs
