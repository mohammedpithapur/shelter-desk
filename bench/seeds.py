"""Run the benchmark on several independent test seeds and report means with 95% bootstrap
confidence intervals (resampling reports). Seed 1 is the tuning set and is never used here.

    python bench/seeds.py                 # seeds 7..11, 1500 households each (~40 min)
    python bench/seeds.py --households 300 --seeds 7 8
"""
import argparse, json, os, random, subprocess, sys
here = os.path.dirname(os.path.abspath(__file__))
ap = argparse.ArgumentParser()
ap.add_argument("--seeds", type=int, nargs="+", default=[7, 8, 9, 10, 11])
ap.add_argument("--households", type=int, default=1500)
ap.add_argument("--reuse", action="store_true", help="reuse per-seed results already on disk")
a = ap.parse_args()
assert 1 not in a.seeds, "seed 1 is the tuning set"
rows = []
for seed in a.seeds:
    out = os.path.join(here, "..", "results", f"bench_seed{seed}_{a.households}.json")
    if not (a.reuse and os.path.exists(out.replace(".json", ".ranks.json"))):
        subprocess.run([sys.executable, os.path.join(here, "run.py"), "--seed", str(seed), "--households", str(a.households), "--out", out], check=True)
    rows += [dict(v, seed=seed) for v in json.load(open(out.replace(".json", ".ranks.json"))).values()]

import numpy as np
rng = np.random.default_rng(0)
B_SAMPLES = 2000


def summary(sub):
    """Hit rates at top-1 and top-3 for A, B, C, with paired 95% bootstrap intervals (resampling reports)."""
    pos = {s: np.array([r[s] if r[s] is not None else 99 for r in sub]) for s in "ABC"}
    idx = rng.integers(0, len(sub), size=(B_SAMPLES, len(sub)))
    e = {"n": len(sub)}
    for k in (1, 3):
        hits = {s: (pos[s] <= k).astype(float) for s in "ABC"}
        boot = {s: hits[s][idx].mean(axis=1) for s in "ABC"}
        ci = lambda v, b: [round(float(v), 3), round(float(np.quantile(b, 0.025)), 3), round(float(np.quantile(b, 0.975)), 3)]
        for s in "ABC": e[f"{s}_top{k}"] = ci(hits[s].mean(), boot[s])
        e[f"C_minus_B_top{k}"] = ci(hits["C"].mean() - hits["B"].mean(), boot["C"] - boot["B"])
        e[f"C_minus_A_top{k}"] = ci(hits["C"].mean() - hits["A"].mean(), boot["C"] - boot["A"])
    return e


res = {"seeds": a.seeds, "households_per_seed": a.households, "bootstrap_samples": B_SAMPLES, "scenarios": {}}
print(f"{len(rows)} matchable reports over seeds {a.seeds}")
f = lambda t: f"{t[0]:.3f} [{t[1]:.3f}, {t[2]:.3f}]"
for sc in ("name known", "wrong name", "name unknown", "all"):
    sub = [r for r in rows if sc == "all" or r["scenario"] == sc]
    e = summary(sub); res["scenarios"][sc] = e
    print(f"\n{sc} (n={len(sub)})")
    for k in (1, 3):
        print(f"  top{k}: A {f(e[f'A_top{k}'])}  B {f(e[f'B_top{k}'])}  C {f(e[f'C_top{k}'])}  C-B {f(e[f'C_minus_B_top{k}'])}  C-A {f(e[f'C_minus_A_top{k}'])}")
json.dump(res, open(os.path.join(here, "..", "results", "benchmark_seeds.json"), "w"), indent=1)
