# Video script — Shelter Desk (target 1:50, hard limit 2:00)

Record at 1440×900, browser zoom 100%, Wi-Fi switched off after the page loads (show the icon once).
Voice: calm, plain. On-screen captions in brackets. Times are cumulative.
Start on the welcome screen. **Try the demo family** opens Hanna's report on the graph tab and plays it (about 7 seconds); **↻ Replay** gives a second take.

---

**0:00–0:15 — Hook (screen: graph tab, demo family already open and finished playing)**
> "This little girl has no name at the shelter. They registered her as 'baby about 3'. Watch what happens when I confirm her big sister."
*(click **Confirm #1: Hannah Kim** at the top of the graph — a green pulse runs along ARRIVED WITH and the baby's record S545 rises to #1, "▲ was #6")*
> "Her real record just jumped from sixth to first, because the two sisters arrived together. That's the graph doing the work."
[caption: Offline. No API key. Synthetic data.]

**0:15–0:32 — The problem**
> "After a disaster, families report who's missing, and shelters register who arrived. Names are misspelled, missing or wrong, ages are guesses, and the internet is often down. Searching by name misses the people who need help most."
*(screen: switch to the **Matches** tab: Hanna's report at the top, the shelter cards with plain-language reasons, and the Family column where Ahhnita's list shows ▲ was #6)*

**0:32–1:05 — Watch Relate search (back to the graph tab, press ↻ Replay; let it play)**
> "One Cypher query runs four searches at once, in this browser tab, on Relate compiled to WebAssembly." *(channels light up)* "Meaning, using a vector index. Words, using full-text. Spelling, using fuzzy name search. Place, using distance from where she was last seen."
> *(scores fill in)* "The ranks are fused into one score."
> *(relatives appear, ARRIVED WITH lights up, S544 glows)* "Then the graph. Her relatives' best matches, and who arrived at the shelter with whom. Hanna's record gets support because Sofia, from the same family, has a strong match who arrived with her. Every number here is a real query result."
*(briefly open "Show the Cypher query")*

**1:05–1:30 — The numbers (screen: README benchmark table)**
> "On five test datasets of 1,500 families each, Shelter Desk puts the right person first for 59 percent of reports. Name search manages 37. When the name is unknown, name search finds nobody, and we get half of them into the top three. A desk worker needs 18 percent fewer checks."
[caption: `make bench` · 95% confidence intervals in the README]

**1:30–1:45 — It runs anywhere**
> "No server, no key, no network. The same Cypher files run in Python for the benchmark and in the browser for the desk. The tests include one that turns the graph step off and checks the score drops, plus a headless browser test of this exact flow."
*(screen: terminal `make test` passing)*

**1:45–1:55 — Close**
> "Shelter Desk. Find a person from a description, a place and their family, offline, in one Relate query."
[caption: live demo link · github link · synthetic data only · not affiliated with any aid organisation]

---

Numbers are from `results/benchmark_seeds.json` and `results/reviews.json`.
