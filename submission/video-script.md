# Video script — Shelter Desk (target 1:50, hard limit 2:00)

Record at 1440×900, browser zoom 110%, network switched off before you start (show it).
Voice: calm, plain. On-screen captions in brackets. Times are cumulative.

---

**0:00–0:15 — Hook (screen: the app, R663 already open, baby's list visible)**
> "This little girl has no name at the shelter. They registered her as 'baby about 3'. Watch what happens when I confirm her big sister."
*(click Confirm on Hanna's match — the baby's true record jumps into the list at #1 with a green ▲)*
> "Her real record just moved to number one, because the two sisters arrived together. That's the graph."
[caption: Offline. No API key. Synthetic data.]

**0:15–0:35 — The problem**
> "After a disaster, families report who's missing and shelters register who arrived. Names are misspelled, missing or wrong, ages are guesses, and the internet is often down. Matching by name alone misses the people who need it most."
*(screen: the two kinds of records side by side — a family report and a shelter record)*

**0:35–1:05 — One Relate query, four kinds of evidence**
*(Describe a person tab; type "elderly man, white beard, walking stick, near the railway station"; Search)*
> "I type a description. One Cypher query, running inside this browser tab on Relate compiled to WebAssembly, searches by meaning with a vector index, by words with full-text, by spelling with fuzzy name search, and by distance from where he was last seen — filtered by sex and an age band."
*(open "Show the Cypher query", scroll once)*
> "Every card says why it's here: meaning number two, place number one."
*(point at chips)*

**1:05–1:30 — The graph and the numbers**
*(screen: README benchmark table)*
> "Then the graph. People who arrived together and relatives from the same family support each other. On five test datasets of fifteen hundred families each, versus a name-only search, Shelter Desk finds [X] more people at rank one — and when the name is unknown, name search finds nobody while we find [Y] percent."
[caption: numbers from `make bench`, 95% confidence intervals in README]

**1:30–1:45 — It runs anywhere**
> "No server, no key, no network. The same Cypher files run in Python for the benchmark and in the browser for the desk. The tests include one that switches the graph step off and checks the score drops, and a headless browser test of this exact flow."
*(screen: terminal `make test` passing, then the airplane-mode icon)*

**1:45–1:55 — Close**
> "Shelter Desk. Find a person from a description, a place and their family — offline, in one Relate query."
[caption: github link · synthetic data only · not affiliated with any aid organisation]

---

Fill [X] and [Y] from `results/benchmark_seeds.json` (scenario "all" C_minus_A_top1, and "name unknown" C_top3).
