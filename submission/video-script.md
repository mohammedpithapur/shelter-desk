# Video script — Shelter Desk (target 1:50, hard limit 2:00)

Record at 1440×900, browser zoom 100%, Wi-Fi switched off after the page loads (show the icon once).
Voice: calm, plain. On-screen captions in brackets. Times are cumulative.
Start on the welcome screen. **Try the demo family** opens Hanna's report on the Matches tab. **How it was found** plays the search (about 7 seconds); **↻ Replay** gives a second take. **Undo** on the confirmed card resets the demo between takes.

---

**0:00–0:15 — Hook (screen: "How it was found" tab, demo family already open and finished playing)**
> "This little girl has no name at the shelter. They registered her as 'girl, about 4'. Watch what happens when I confirm her big sister."
*(click **Confirm: S544 is Hanna** under the records — the record turns green, an amber dot runs along "arrived with" and the baby's record S545 rises to #1, "▲ 5 from #6")*
> "Her real record just jumped from sixth to first, because the two sisters arrived together. That's the graph doing the work."
[caption: Offline. No API key. Synthetic data.]

**0:15–0:32 — The problem**
> "After a disaster, families report who's missing, and shelters register who arrived. Names are misspelled, missing or wrong, ages are guesses, and the internet is often down. Searching by name misses the people who need help most."
*(screen: **Back to matches**: Hanna's report at the top, the CONFIRMED stamp, the cards with plain reasons, and the Family panel where Ahhnita's box glows amber: "List changed, #6 → #1")*

**0:32–1:05 — Watch Relate search (press Undo, open "How it was found", let it play)**
> "One Cypher query runs four searches at once, in this browser tab, on Relate compiled to WebAssembly." *(channels light up)* "Meaning, using a vector index. Words, using full-text. Spelling, using fuzzy name search. Place, using distance from where she was last seen."
> *(scores fill in)* "The ranks are fused into one score."
> *(relatives appear, the amber "arrived with" links draw, S544 goes from 100 to 125)* "Then the graph. Her relatives' best matches, and who arrived at the shelter with whom. Hanna's record gets support because Sofia, from the same family, has a strong match who arrived with her. Every number here is a real query result."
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
