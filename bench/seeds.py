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

hit = lambda p, k: 1.0 if p is not None and p <= k else 0.0
def stat(sub, sys_, k): return sum(hit(r[sys_], k) for r in sub) / len(sub)
def ci(sub, f, n=2000, rng=random.Random(0)):
    vals = sorted(f([sub[rng.randrange(len(sub))] for _ in sub]) for _ in range(n))
    return vals[int(0.025 * n)], vals[int(0.975 * n)]

res = {"seeds": a.seeds, "households_per_seed": a.households, "scenarios": {}}
print(f"{len(rows)} matchable reports over seeds {a.seeds}")
for sc in ("name known", "wrong name", "name unknown", "all"):
    sub = [r for r in rows if sc == "all" or r["scenario"] == sc]
    e = {"n": len(sub)}
    for k in (1, 3):
        for s in "ABC":
            v = stat(sub, s, k); lo, hi = ci(sub, lambda x: stat(x, s, k)); e[f"{s}_top{k}"] = [round(v, 3), round(lo, 3), round(hi, 3)]
        d = lambda x: stat(x, "C", k) - stat(x, "B", k); lo, hi = ci(sub, d); e[f"C_minus_B_top{k}"] = [round(d(sub), 3), round(lo, 3), round(hi, 3)]
        d2 = lambda x: stat(x, "C", k) - stat(x, "A", k); lo, hi = ci(sub, d2); e[f"C_minus_A_top{k}"] = [round(d2(sub), 3), round(lo, 3), round(hi, 3)]
    res["scenarios"][sc] = e
    f = lambda t: f"{t[0]:.3f} [{t[1]:.3f}, {t[2]:.3f}]"
    print(f"\n{sc} (n={len(sub)})")
    for k in (1, 3):
        print(f"  top{k}: A {f(e[f'A_top{k}'])}  B {f(e[f'B_top{k}'])}  C {f(e[f'C_top{k}'])}  C-B {f(e[f'C_minus_B_top{k}'])}  C-A {f(e[f'C_minus_A_top{k}'])}")
json.dump(res, open(os.path.join(here, "..", "results", "benchmark_seeds.json"), "w"), indent=1)
