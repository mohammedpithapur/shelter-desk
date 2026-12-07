# Compliance check: Relate by Neo4j Hackathon

Rules: https://relate.devpost.com/rules. Deadline: Sat 12 Dec 2026, 07:30 IST (Fri 11 Dec, 6:00 PM PST).

| Requirement | Status | Evidence |
|---|---|---|
| Uses Relate in a meaningful way | ✓ | `relate-db` 1.5.0 (Python) and `@relate/relate-wasm` 1.5.0 (browser). Vector, full-text, point and graph queries; README "Relate features used" |
| Public GitHub repo with topic `relate` (+ `relate-neo4j-hackathon`) | **Needs Mohammed** | Creating a public repo needs his yes. The repo is ready to push (git bundle in project files) |
| Setup instructions a judge can follow | ✓ | README "Run it": one command (`python3 -m http.server`), `make test`, `make bench`; clean-clone test passed |
| Demo video ≤ 2 min, viewable without login | **Mohammed records** | Script: `submission/video-script.md` (about 1:50) |
| Screenshots (optional) | ✓ | `submission/screenshots/` (taken by the headless test) |
| Statement of Relate capabilities, third-party tools, AI tools | ✓ | README "Relate features used" and "Disclosure"; `submission/devpost-text.md` |
| Paid APIs: provider, model, `.env.example` | n/a | No key or paid service is used anywhere |
| Significant AI use disclosed | ✓ | README and Devpost text name Claude Code |
| Started on/after 11 Nov 2026; earlier work disclosed | ✓ | Work started in December 2026; first commit 4 Dec 2026; no earlier code reused |
| Third-party code and data with licences | ✓ | Relate WASM vendored unmodified (Apache-2.0, `app/vendor/relate-wasm/NOTICE.md`); WordLlama table (MIT, `shelterdesk/assets/LICENSE-wordllama.txt`); RapidFuzz (MIT) |
| Relate logo / mascot unmodified | n/a | Not used |
| Persistent Relate store judges can inspect (Devpost checklist) | ✓ | `data/shelterdesk.rl`, one file, built by `make store`; README "The saved store and MCP" says which mode and why |
| Store files < 500 MB (> 100 MB needs LFS) | ✓ | `data/shelterdesk.rl` is 34 MB; no LFS needed |
| Honest claims and numbers | ✓ | Benchmark on held-out seeds with a named baseline and 95% CIs; tuning seed kept separate; limits section says where name search is already strong |
| No real people or organisations; no affiliation claim | ✓ | Synthetic generator only; banner in the app and README |
| Repo stays public through judging | **Mohammed** | Don't make it private or delete it until winners are announced |
| Devpost entry submitted before the deadline | **Mohammed** | Paste from `submission/devpost-text.md`; target Fri 11 Dec 07:30 IST |
