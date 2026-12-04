"""How many yes/no reviews does a desk worker need?  B (no graph) vs C (graph re-rank on confirm).

Simulation, identical for B and C: go family by family; within a family, take the report whose
top candidate is most certain first; look at its candidates in ranked order (at most 5 reviews);
if the true record is among them, confirm it. A confirmed shelter record is removed from every
other report's list in both B and C. Only C re-ranks the relatives after each confirmation.
Reports with no true record in the shelter are not counted (the same for both).
"""
import json, os, sys, time, argparse
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from shelterdesk.gen import generate
from shelterdesk.matcher import Matcher

ap = argparse.ArgumentParser()
ap.add_argument("--households", type=int, default=600)
ap.add_argument("--seed", type=int, default=7)
ap.add_argument("--out", default="results/reviews.json")
a = ap.parse_args()
d = generate(a.households, seed=a.seed)
truth = {k: v for k, v in d["truth"].items() if v}
fam = {}
for r in d["reports"]: fam.setdefault(r["household"], []).append(r["rid"])


def simulate(graph):
    m = Matcher(d)
    m.build_candidates()
    if graph: m.propagate(w=0.25, rounds=2)
    reviews = resolved = counted = 0
    for hid in sorted(fam):
        todo = list(fam[hid])
        while todo:
            best = max(todo, key=lambda rid: (m.ranking_for(rid, 1)[1] or [0])[0])
            todo.remove(best)
            if best not in truth: continue
            counted += 1
            sids, _ = m.ranking_for(best, 5)
            if truth[best] in sids:
                reviews += sids.index(truth[best]) + 1; resolved += 1
                m.confirm(best, truth[best], rerank=graph)
            else:
                reviews += 5
    return {"reports": counted, "resolved_within_5": resolved, "resolved_share": resolved / counted, "total_reviews": reviews, "reviews_per_report": reviews / counted}


t = time.time(); b = simulate(False); c = simulate(True)
res = {"households": a.households, "seed": a.seed, "B_no_graph": b, "C_graph_rerank": c, "seconds": round(time.time() - t, 1)}
os.makedirs(os.path.dirname(a.out), exist_ok=True)
json.dump(res, open(a.out, "w"), indent=1)
print(json.dumps(res, indent=1))
