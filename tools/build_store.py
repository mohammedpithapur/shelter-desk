"""Write the demo graph to one Relate file, data/shelterdesk.rl, so it can be inspected without the app.

    python tools/build_store.py            # about 10 s
    relate serve --mcp stdio --database data/shelterdesk.rl --read-only

The store holds exactly what the browser app builds in memory on load, after every report has been
matched: Shelter and Report nodes with embeddings and points, COMPANION (arrived together) and
RELATIVE (same family) edges, and a CANDIDATE edge per report and candidate with its fused score,
the per-channel ranks behind it (`why`, e.g. ["meaning#2", "place#1"]) and the score after the
relatives step. Nothing is confirmed; confirming is the desk worker's job.
"""
import json, os, sys, time
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from shelterdesk.matcher import Matcher

ROOT = os.path.join(os.path.dirname(__file__), "..")


def main(src="data/demo.json", out="data/shelterdesk.rl"):
    src, out = os.path.join(ROOT, src), os.path.join(ROOT, out)
    if os.path.exists(out): os.remove(out)
    d = json.load(open(src, encoding="utf8"))
    t0 = time.time()
    m = Matcher(d, database=out)
    m.build_candidates()
    m.propagate()
    counts = m.run("MATCH (n) RETURN labels(n)[0] AS label, count(*) AS n ORDER BY label")
    edges = m.run("MATCH ()-[e]->() RETURN type(e) AS type, count(*) AS n ORDER BY type")
    m.db.close()
    print(f"wrote {os.path.relpath(out, ROOT)} ({os.path.getsize(out) / 1e6:.1f} MB) in {time.time() - t0:.1f} s")
    for x in counts + edges: print(" ", x.get("label") or x.get("type"), x["n"])


if __name__ == "__main__":
    main(*sys.argv[1:])
