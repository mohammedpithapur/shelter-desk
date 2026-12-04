"""Reproducible benchmark: name-only vs description+place (no graph) vs full Shelter Desk (graph).

    python bench/run.py            # full test set (seed 7, 1500 households)
    python bench/run.py --quick    # small set for a smoke test

Parameters (propagation weight 0.25, support threshold 0.8, 1 round) were chosen on a separate tuning set
(seed 1, data/tune.json) and never on the test set.
"""
import json, os, sys, time, argparse
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from rapidfuzz import fuzz, process
from shelterdesk.gen import generate
from shelterdesk.matcher import Matcher

ap = argparse.ArgumentParser()
ap.add_argument("--quick", action="store_true")
ap.add_argument("--households", type=int, default=1500)
ap.add_argument("--seed", type=int, default=7)
ap.add_argument("--out", default="results/benchmark.json")
a = ap.parse_args()
n = 250 if a.quick else a.households
d = generate(n, seed=a.seed)
rep = {r["rid"]: r for r in d["reports"]}; sh = {s["sid"]: s for s in d["shelter"]}
truth = {k: v for k, v in d["truth"].items() if v}


def scenario(rid):
    r, s = rep[rid], sh[truth[rid]]
    if r["name_mode"] == "missing" or s["name_mode"] == "missing": return "name unknown"
    if r["name_mode"] == "wrong": return "wrong name"
    return "name known"


def metrics(rank):
    out, allm = {}, [0, 0, 0, 0.0]
    for rid, t in truth.items():
        sc = scenario(rid); c = rank.get(rid, [])
        pos = c.index(t) + 1 if t in c else None
        for k in (sc, "all"):
            o = out.setdefault(k, [0, 0, 0, 0.0]); o[0] += 1; o[1] += pos == 1; o[2] += pos is not None and pos <= 3; o[3] += 1.0 / pos if pos else 0.0
    return {k: {"n": v[0], "top1": v[1] / v[0], "top3": v[2] / v[0], "mrr": v[3] / v[0]} for k, v in out.items()}


# A: name only (fuzzy match on first + last name), the usual desk workflow, with the same
# sex and estimated-age filter that B and C use, so the comparison is fair.
from shelterdesk.matcher import age_tolerance
rank_a = {}
t0 = time.time()
for rid, r in rep.items():
    if not r["name"]: rank_a[rid] = []; continue
    tol = age_tolerance(r["age"])
    pool = [(sid, ((s["name"] or "") + " " + (s["last"] or "")).strip()) for sid, s in sh.items()
            if s["name"] and s["sex"] == r["sex"] and abs(s["age"] - r["age"]) <= tol]
    if not pool: rank_a[rid] = []; continue
    q = (r["name"] + " " + (r["last"] or "")).strip()
    res = process.extract(q, [p[1] for p in pool], scorer=fuzz.WRatio, limit=5)
    rank_a[rid] = [pool[i][0] for _, _, i in res]
t_a = time.time() - t0

m = Matcher(d)
t0 = time.time(); m.build_candidates(); t_b = time.time() - t0
rank_b = m.ranking()
t0 = time.time(); m.propagate(); t_c = time.time() - t0
rank_c = m.ranking()

res = {"households": n, "seed": a.seed, "reports": len(rep), "shelter_records": len(sh), "matchable_reports": len(truth),
       "A_name_only": metrics(rank_a), "B_description_place_no_graph": metrics(rank_b), "C_with_graph": metrics(rank_c),
       "seconds": {"A": round(t_a, 1), "B_candidates": round(t_b, 1), "C_propagate": round(t_c, 1)}}
os.makedirs(os.path.dirname(a.out), exist_ok=True)
json.dump(res, open(a.out, "w"), indent=1)
pos = lambda rank, rid: (rank.get(rid, []).index(truth[rid]) + 1) if truth[rid] in rank.get(rid, []) else None
json.dump({rid: {"scenario": scenario(rid), "A": pos(rank_a, rid), "B": pos(rank_b, rid), "C": pos(rank_c, rid)} for rid in truth},
          open(a.out.replace(".json", ".ranks.json"), "w"))
print(f"reports {len(rep)}, shelter records {len(sh)}, matchable reports {len(truth)}")
print(f"{'scenario':14s} {'n':>5s} | {'A top3':>7s} {'B top3':>7s} {'C top3':>7s} | {'A top1':>7s} {'B top1':>7s} {'C top1':>7s}")
for k in ("name known", "wrong name", "name unknown", "all"):
    A, B, C = res["A_name_only"][k], res["B_description_place_no_graph"][k], res["C_with_graph"][k]
    print(f"{k:14s} {A['n']:5d} | {A['top3']:7.3f} {B['top3']:7.3f} {C['top3']:7.3f} | {A['top1']:7.3f} {B['top1']:7.3f} {C['top1']:7.3f}")
print("seconds:", res["seconds"])
