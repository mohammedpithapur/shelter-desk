# Devpost submission text — Shelter Desk

**Tagline (≤ 200 chars):** Find a missing person from a description, a place and their relatives — offline, in one Relate query. Confirm one match and the family's other matches re-rank through the graph.

**Built with:** relate, relate-wasm, mcp, cypher, webassembly, python, javascript, wordllama, rapidfuzz

---

## Inspiration
After a flood or earthquake, two lists grow at once: families reporting who is missing, and shelters registering who arrived. Names are misspelled, missing or wrong, ages are staff guesses, and the network is often down. Matching by name alone misses exactly the people who need it most: small children, people who can't speak for themselves, people registered as "woman about 30, no ID".

## What it does
A desk worker opens a family report, or just types a description and clicks the map where the person was last seen. Shelter Desk ranks the shelter records and says why each one is there ("meaning #2 · place #1 · arrived with S544, confirmed match for relative Hanna"). When the worker confirms one person, that shelter record is taken, and the relatives' matches re-rank instantly through the graph. Everything runs in one browser tab with no network and no API key.

## How we use Relate (Relate and connected context)
- **One Cypher query, four kinds of evidence:** a `VECTOR INDEX` search over description embeddings filtered by sex inside the index (`WITH [s.sex]`), a `FULLTEXT` search over descriptions, a fuzzy `FULLTEXT` search over names (`anita~`), and `point.distance` from the last-seen point — fused by reciprocal rank in a `CALL { … UNION ALL … }` subquery, with per-channel ranks kept as the explanation.
- **Connected context does the real work:** `Report –RELATIVE– Report`, `Shelter –COMPANION– Shelter` (arrived together), `Report –CANDIDATE→ Shelter`. A multi-hop pattern (report → relative → relative's strong candidate → arrived with → this candidate) adds support; confirming a match re-ranks only the relatives.
- **Embedded everywhere:** the same `.cypher` files run in `relate-db` (Python) for the benchmark and in `@relate/relate-wasm` in the browser for the app. No server.
- **A store you can open:** the app runs in memory, so nothing is written on a desk's device; the same matched graph is saved as one file, `data/shelterdesk.rl` (34 MB), with every candidate's score and the reasons behind it.
- **MCP, read-only:** `relate serve --mcp stdio --database data/shelterdesk.rl --read-only` lets an assistant such as Claude answer "why is this the top match?" from the graph. `make mcp-check` tests it, including that writes are refused and the file is unchanged.

## Functionality and completeness
Working browser app (search, family reports, confirm, re-rank with ▲/▼ movement, map, answer-key toggle, "show the Cypher query"); reproducible benchmark over 5 seeds; desk-worker review simulation; pytest core tests including a break-it test; headless-Chrome end-to-end test; JS/Python embedder parity test.

## Measured results
On 5 held-out synthetic datasets (1,500 households each, 15,714 matchable reports), with paired 95% bootstrap intervals:
- **Right person at #1: name-only search 37.3% → Shelter Desk 59.0%** (+21.7 points, CI +20.8 to +22.6). In the top 3: 50.2% → 70.6%.
- **The graph step alone adds 11.4 points at #1** (CI +10.9 to +11.9).
- **When the name is unknown** (36% of reports), name search finds no one. Shelter Desk puts 51.4% in the top 3.
- **Desk simulation:** 18% fewer checks per report (2.51 → 2.07), and 79.1% of people found within 5 checks instead of 73.8%.
- **Honest limit:** for a known, correctly spelled name, plain name search gets into the top 3 slightly more often (84.1% against our 82.1%).

## Usefulness
Family tracing after disasters is slow, manual and often offline. Shelter Desk runs on any laptop, keeps data on the device, and helps most where name search fails: wrong or unknown names. It is a demonstration on synthetic data; real use would need consent, data protection, and people who run family tracing.

## Documentation and reproducibility
`python3 -m http.server` and open `/app/` — that's the whole install for the app. `make test`, `make bench`, `make reviews` reproduce every number. `make store` rebuilds the saved Relate file and `make mcp-check` queries it over MCP. Pinned versions, vendored unmodified Relate WASM, architecture diagram, honest limits section in the README.

## Creativity
Missing-person matching is usually a name search. We treat it as a graph problem: the family that reported together and the group that arrived together are evidence. Relate's mix of vector, full-text, spatial and graph in one embedded engine — even in a browser tab — is what makes that possible offline.

## Challenges
- The embedding model host was unreachable from our build environment, so we built a 256-d static embedder from the MIT WordLlama table with our own BPE tokenizer, byte-identical in Python and JavaScript.
- Our first graph step *hurt* top-1 for people who arrived alone (noise from weak relative candidates). A support threshold, tuned only on a separate seed, fixed it.

## What's next
A real transformer embedder in a web worker; persistent storage (OPFS) so a desk keeps its work across restarts; sharing `.rl` files between offline desks; review with people who do family tracing.

## Disclosure
Built during the submission period by Mohammed Pithapur with AI assistance (Claude Code). Synthetic data only. Not affiliated with or endorsed by any aid organisation. Relate (Apache-2.0, Neo4j), WordLlama table (MIT, Lee Miller), RapidFuzz (MIT, baseline only).
