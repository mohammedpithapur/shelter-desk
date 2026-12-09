# Shelter Desk

**Find a missing person from a description, a place and their relatives — offline, in one Relate query.**

After a flood or an earthquake, two lists grow at the same time. Families report who is missing ("my daughter Anita, 29, glasses, orange vest, last seen near the bus depot"). Shelter staff register who arrived ("woman about 30, spectacles, orange jacket, no ID, came in with a baby"). The names are misspelled, missing or wrong, ages are guesses, and the internet is down. Matching the two lists by name alone misses most of the people who most need it.

Shelter Desk matches the lists on a laptop with no network and no API key. One Cypher query fuses four kinds of evidence — **meaning** (vector search over descriptions), **words** (full-text), **spelling** (fuzzy name search) and **place** (distance from the last-seen point). Then the **graph** does what a list can't: people who arrived at a shelter together, and relatives reported by the same family, support each other. When a desk worker confirms one match, the relatives' candidates re-rank instantly.

> Demo data only. Every person, family, shelter and place here is synthetic. Shelter Desk is not affiliated with or endorsed by any aid organisation.

![Hanna's family report after the desk confirms her record: the stamp, and her baby sister's list changed from #6 to #1](submission/screenshots/ui/6-confirmed.png)

![How it was found: the report, four searches, the shelter records, the relatives' best matches, and the "arrived with" links that move them](submission/screenshots/ui/5-how-found-confirmed.png)

*"How it was found" draws the live query results: the four searches, the fused scores, the relatives' best matches and the arrived-with links that carry evidence across the family.*

## Run it

**Live demo:** https://mohammedpithapur.github.io/shelter-desk/ (static page; everything runs in your browser, nothing is sent anywhere).

**No API key, no account, no network.** Nothing in this project calls a paid or remote service.

**Browser app (nothing to install).** Needs Python 3 only to serve static files:

```bash
git clone https://github.com/mohammedpithapur/shelter-desk && cd shelter-desk
python3 -m http.server 8000        # or: make demo
# open http://localhost:8000/app/
```

Everything runs in the tab: Relate compiled to WebAssembly, the text embedder, and the same `.cypher` files the benchmark uses. When the status says **Runs offline in this browser** you can switch off the network and it keeps working. To start fast, the demo records' description vectors are precomputed (`data/demo_vectors.bin`, 1.7 MB, `make vectors`; identical to what the browser embedder computes), every file downloads in parallel, and the 9 MB text embedder loads in the background for typed searches. A click on **Try the demo family** during loading is remembered and opens as soon as the graph is built.

Try it:
1. Press **Try the demo family** on the welcome screen. It opens Hanna Kim, 6: the five best shelter records with plain reasons ("similar description", "near last-seen place · 2.4 km", "arrived with Sofia Kim's likely match · +25"), and her family on the right.
2. Open **How it was found** to watch the search play: the report, four searches in one Relate query, the fused scores, the relatives' best matches, then the amber **arrived with** links.
3. Her baby sister Ahhnita (R664) is registered at a shelter with no name; her true record starts at #6. Press **This is Hanna** (or **Confirm** under the records). The stamp lands, the evidence travels along the arrived-with link, and Ahhnita's list changes: **#6 → #1**. **Undo** puts everything back.
4. **Search** (top bar): open any family report, or describe someone (name, sex and age are optional), set the last-seen place on the map or from a landmark, and press **Find shelter records**. **Show the Cypher query that ran** is under the graph.
5. **Demo tools** (footer) → **Show the answer key** marks the synthetic ground truth.
6. On a phone the same screens fit one column, with a **Family** tab and a sheet that says whose list changed.

**Benchmark and tests (Python 3.10+):**

```bash
make test          # core-path tests, ~30 s
make bench-quick   # small benchmark, ~1 min
make bench         # full benchmark: 5 test seeds x 1,500 households, ~40 min
make reviews       # desk-worker review simulation
make test-app      # headless-browser test of the app (needs Chrome; run `npm install` first)
```

Pinned versions: `relate-db==1.5.0` (Python), `@relate/relate-wasm@1.5.0` (vendored, unmodified, in `app/vendor/relate-wasm`), `rapidfuzz==3.14.7`, `numpy==2.5.5`. The optional MCP step uses the Relate CLI v1.5.0.

## The saved store and MCP

**Which Relate mode, and why.** The browser app runs Relate **in memory**: a desk opens the page, the graph is built in about 2 seconds, and nothing is written to the device, which matters for data about missing people. So that judges (and a supervisor) can inspect the result without the app, the same graph is also saved as a **single file**, [`data/shelterdesk.rl`](data/shelterdesk.rl) (34 MB). One file is easy to copy between offline desks or hand to a reviewer; a directory store would add nothing here because nothing writes to it after it is built.

The file holds exactly what the app builds on load, after every report has been matched: 906 `Report` and 745 `Shelter` nodes with embeddings and points, `RELATIVE` and `COMPANION` (arrived together) edges, and 13,590 `CANDIDATE` edges, each with the fused score, the per-channel ranks behind it (`why`, e.g. `["meaning#4", "words#1", "spelling#1", "place#9"]`) and the score after the relatives step. It is built by our Python code from `data/demo.json` with the same `.cypher` files:

```bash
make store        # rebuilds data/shelterdesk.rl, about 20 s
```

Open it from Python with `relate.connect("data/shelterdesk.rl", read_only=True)`, or with the [Relate CLI](https://github.com/relatedb/relate#install).

**Ask it from an AI assistant (MCP, read-only).** The Relate CLI serves the file over MCP, so an assistant such as Claude Code or Claude Desktop can answer questions like "why is S544 the top match for R663?" from the graph itself. `--read-only` means the server offers only `get_schema` and `read_cypher`; a write is refused and the file is never changed.

```bash
# Claude Code
claude mcp add shelterdesk -e RELATE_TELEMETRY=0 -- relate serve --mcp stdio --database "$PWD/data/shelterdesk.rl" --read-only
```

```json
{ "mcpServers": { "shelterdesk": {
    "command": "relate",
    "args": ["serve", "--mcp", "stdio", "--database", "/full/path/to/shelter-desk/data/shelterdesk.rl", "--read-only"],
    "env": { "RELATE_TELEMETRY": "0" } } } }
```

`make mcp-check` (`tools/mcp_check.py`, standard library only) does what a host does: it starts that server, lists the tools, asks for the schema, asks for the featured family's top matches and the relatives' evidence, checks that a write is refused, and checks the file's hash is unchanged.

The standalone Relate CLI sends anonymous usage metrics by default (command shapes, no queries, paths or data; see its [README](https://github.com/relatedb/relate#telemetry)). Every command here sets `RELATE_TELEMETRY=0`. The browser app and the Python package send nothing.

## How it works

```mermaid
flowchart LR
  subgraph Inputs
    R[Family report<br/>name? description, age, sex,<br/>last-seen point, relatives]
    S[Shelter register<br/>name? description, staff age estimate,<br/>site, arrived-with group]
  end
  subgraph Relate["Relate (embedded: Python or WebAssembly in the browser)"]
    direction TB
    Q1["Stage 1 — one Cypher query<br/>VECTOR INDEX (meaning)<br/>FULLTEXT (words)<br/>FULLTEXT fuzzy ~ (spelling)<br/>point.distance (place)<br/>filtered by sex + age band,<br/>fused by reciprocal rank"]
    G[(Graph<br/>Report -RELATIVE- Report<br/>Shelter -COMPANION- Shelter<br/>Report -CANDIDATE- Shelter)]
    Q2["Stage 2 — graph re-rank<br/>support = strong candidates of relatives<br/>who arrived with this person"]
    C["Confirm<br/>record taken, relatives re-ranked"]
    Q1 --> G --> Q2 --> G
    C --> G
  end
  R --> Q1
  S --> G
  G --> UI[Ranked matches with reasons:<br/>meaning #2 · place #1 ·<br/>arrived with S605, confirmed for relative]
```

**Stage 1 — candidates (`queries/candidates_named.cypher`).** For each report, four `SEARCH`/`MATCH` branches inside one `CALL { … UNION ALL … }` each return a ranked list. They are fused with reciprocal rank fusion, keeping the per-channel ranks as the reason shown on screen ("meaning #2, place #1"). Sex is a filter inside the vector index (`WITH [s.sex]`); age uses a tolerance band because shelter staff estimate it. Each candidate becomes a `CANDIDATE` edge with a base score.

**Stage 2 — the graph (`queries/propagate.cypher`).** A candidate gets support when a relative of the report has a strong candidate (score ≥ 0.8) who arrived at the shelter together with it:

```
score(r → s) = base(r → s) + 0.25 × Σ over relatives r2 of  max score(r2 → s2),  s2 –COMPANION– s,  if ≥ 0.8
```

Weak relative candidates give no support, so a person who arrived alone is not pushed down by noise. The weight, threshold and number of rounds were chosen on a separate tuning seed (seed 1) and never on the test seeds.

**Confirm (`queries/confirm.cypher`, `taken.cypher`).** A confirmed match scores 2.0, the report's other candidates drop out, the shelter record is removed from every other report's list, and only the relatives are re-ranked — a few milliseconds in the browser.

### Relate features used

| Feature | Where |
|---|---|
| Embedded Python (`relate.Connection(":memory:")`) | `shelterdesk/matcher.py`, benchmark, tests |
| WebAssembly in the browser (`@relate/relate-wasm`) | `app/app.js` — the whole app, offline |
| Vector index with a filter property (`WITH [s.sex]`) and `SEARCH … VECTOR INDEX … WHERE` | `queries/schema.cypher`, `candidates_*.cypher` |
| Full-text index, including fuzzy terms (`anita~`) | names and descriptions |
| Points, `point.distance`, point index | last-seen place, shelter location |
| `CALL { … UNION ALL … }` subquery, aggregation | rank fusion in one query |
| Multi-hop pattern matching | `propagate.cypher`, `explain.cypher` (Report–Report–Shelter–Shelter) |
| Graph view built from query rows | `app/graphview.js` draws the rows of the candidate, `COMPANION` and `explain` queries; every score and rank on screen is a Relate result |
| `MERGE`, `SET`, `UNWIND` batch loads | confirm, re-rank, loading |
| Single-file store (`relate.Connection("data/shelterdesk.rl")`) | `tools/build_store.py` writes `data/shelterdesk.rl` |
| MCP server, read-only (`relate serve --mcp stdio --read-only`) | `tools/mcp_check.py`; assistant setup in [The saved store and MCP](#the-saved-store-and-mcp) |

The same `.cypher` files run in Python and in the browser. The JavaScript embedder reproduces the Python one exactly (`tests/embedder_parity.mjs`, cosine 1.000000).

**Offline embeddings.** Descriptions are embedded with the static WordLlama `l2_supercat` 256-d token table (MIT), quantised to int8 per row (8 MB) with a small BPE tokenizer written for this project, so no model download or GPU is needed. It is a bag-of-tokens model: fast and private, but weaker than a transformer.

## Does the graph help? Measured, with a baseline

We compare three ways of ranking the shelter register for every family report whose person really is in a shelter:

- **A, name only:** fuzzy name search (RapidFuzz `WRatio`), with the same sex and age filter. This is how a desk usually searches.
- **B, Shelter Desk without the graph:** the one fused Relate query (meaning, words, spelling, place).
- **C, Shelter Desk:** B plus the graph re-rank.

The test data is **5 independent seeds × 1,500 households** (about 22,500 family reports, 18,500 shelter records and 15,714 reports whose person is in a shelter). The graph settings were chosen on seed 1, which is never used for testing. The brackets are paired 95% bootstrap intervals over reports. Reproduce with `make bench`; results are in `results/benchmark_seeds.json`.

| Name situation (share of reports) | Found at #1: A → B → **C** | Found in top 3: A → B → **C** |
|---|---|---|
| Name known (59%) | 63.0% → 57.4% → **69.4%** | **84.1%** → 70.5% → 82.1% |
| Wrong name (5%) | 6.4% → 48.9% → **61.2%** | 14.6% → 63.6% → **73.5%** |
| Name unknown (36%) | 0% → 31.6% → **41.8%** | 0% → 43.4% → **51.4%** |
| **All** | 37.3% → 47.7% → **59.0%** | 50.2% → 60.4% → **70.6%** |

- **Compared with name-only search, Shelter Desk puts the right person at #1 for 21.7 points more reports** (95% CI +20.8 to +22.6), and in the top 3 for 20.5 points more (+19.7 to +21.3).
- **The graph step alone adds 11.4 points at #1** (+10.9 to +11.9) over the same query without it.
- **Where name search is already good, it stays better in one place.** For a known, correctly spelled name, plain name search gets the person into the top 3 slightly more often: 84.1% against our 82.1%, a gap of 2.0 points (CI 1.0 to 2.9). Shelter Desk is still better at #1 for those reports (+6.4 points).
- **Small registers gain less.** With 150 households the graph has less to work with, and on the tuning seed its #1 rate for known names was 2 points below the query without the graph.

**Desk simulation (`make reviews`, seed 7, 1,500 households, 3,069 reports).** A desk worker goes family by family, checks up to 5 candidates per report and confirms the true one when they see it.

| | No graph (B) | Shelter Desk (C) |
|---|---|---|
| People found within 5 checks | 73.8% | **79.1%** |
| Checks per report | 2.51 | **2.07** (18% fewer) |

**Speed.** The browser loads about 900 reports and 750 shelter records, builds the graph and indexes in about 2 seconds. A search plus re-rank then takes well under a second in the tab.

## Tests

- `tests/test_core.py` (pytest): embedder, generator determinism and realism, sex/age filtering, true match in top 3, confirm takes the record and re-ranks, and a **break-it test**: with the graph step switched off (w = 0) ranking quality must drop. Deliberately breaking the `COMPANION` pattern in `propagate.cypher` makes this test fail (checked).
- `tests/smoke_app.mjs`: a fresh headless Chrome loads the app, then switches the network off, opens the featured family (R663), checks the graph view draws every candidate and reaches the arrived-together step, confirms the true match, checks the relative's true record moves to #1 (in the list and in the graph), runs a typed search, and fails on any console error.
- `tools/ui_shots.mjs`: screenshots of every screen, desktop and phone (used for `submission/screenshots/ui/`).
- `tests/embedder_parity.mjs`: JavaScript and Python embeddings agree.

## Limits (honest)

- **Synthetic data.** Results are on generated registries (`shelterdesk/gen.py`) with realistic noise — misspelled, wrong and missing names, staff age estimates, paraphrased descriptions, families split across shelters — but they are not real records, and real data will be messier.
- When the name is known and spelled right, a plain fuzzy name search is already strong; Shelter Desk's gain is mostly when the name is wrong or unknown, and in top-1 through the graph.
- The map is a fictional 20 km grid (Relate supports points and distances, not polygons).
- The embedder is a static token model, not a transformer.
- This is a demonstration, not a deployed tool. Real use would need consent, data protection and review by people who run family tracing.

## Data and safety

All people are invented by the generator; names come from a mixed list of common first names. No real person, organisation or event is represented. Nothing leaves the machine: no network calls, no telemetry, no keys. (The one exception is optional: the standalone Relate CLI used for MCP has anonymous usage metrics on by default, which our commands switch off with `RELATE_TELEMETRY=0`.)

## Disclosure

- Built for the Relate by Neo4j Hackathon. All code, data generation and assets in this repo were made during the submission period (work started in December 2026, after submissions opened on 11 Nov 2026 Pacific); no earlier project was reused.
- Built by Mohammed Pithapur, with significant AI assistance (Claude Code) for code and writing.
- Relate (`relate-db`, `@relate/relate-wasm`) — Apache-2.0, by Neo4j. Vendored unmodified. The Relate CLI (optional, for MCP) is installed separately and not included.
- WordLlama embedding table — MIT, © 2024 Lee Miller; extracted from the `wordllama` wheel by `tools/build_embedder_assets.py`.
- RapidFuzz — MIT (baseline only).
- Demo video: recorded automatically with Playwright driving this app; the voiceover is synthetic, made with Kokoro-82M text-to-speech (Apache-2.0).

## Layout

```
app/            browser app (index.html, app.js, graphview.js, embedder.js, vendor/relate-wasm)
queries/        every Cypher query, shared by Python and the browser
shelterdesk/    generator, embedder, matcher (Python)
bench/          run.py (one seed), seeds.py (5 seeds + CIs), reviews.py (desk simulation)
tests/          pytest core tests, headless app test, embedder parity
data/demo.json  the demo's synthetic registries
data/shelterdesk.rl  the same graph, matched, as one Relate file (make store)
results/        benchmark outputs
```

## Licence

Apache-2.0 (see `LICENSE`).
