"""Build data/demo.json for the browser app: a smaller synthetic town, landmarks, shelter names,
and one featured family used in the video. Every record is invented.

    python tools/make_demo.py
"""
import json, math, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from shelterdesk.gen import generate
from shelterdesk.matcher import Matcher

LANDMARKS = ["Railway Station", "Central Market", "River Bridge", "District Hospital", "Bus Depot", "Clock Tower",
             "Stadium", "Harbour", "Old Mill", "Riverside Park", "High School", "Water Tower"]
SITES = ["Shelter A (Town Hall)", "Shelter B (Sports Hall)", "Shelter C (North School)", "Shelter D (Community Centre)",
         "Shelter E (Library)", "Shelter F (East School)", "Shelter G (Exhibition Ground)", "Shelter H (College)",
         "Shelter I (Youth Club)", "Shelter J (Warehouse)", "Shelter K (South School)", "Shelter L (Church Hall)"]


def main(households=300, seed=11, out="data/demo.json"):
    d = generate(households, seed=seed)
    ext = d["extent_m"]
    import random
    rng = random.Random(seed)
    d["landmarks"] = [{"name": n, "x": rng.uniform(0.1, 0.9) * ext, "y": rng.uniform(0.1, 0.9) * ext} for n in LANDMARKS]
    d["site_names"] = SITES[:len(d["sites"])]
    for r in d["reports"]:
        lm = min(d["landmarks"], key=lambda l: math.hypot(l["x"] - r["x"], l["y"] - r["y"]))
        r["near"] = lm["name"] if math.hypot(lm["x"] - r["x"], lm["y"] - r["y"]) < 2500 else None
    # Pick the featured family: an elderly person and an unnamed young child, both found, who arrived together,
    # where confirming the elder moves the child's true record up the list.
    m = Matcher(d)
    m.build_candidates(); m.propagate()
    truth = d["truth"]
    rep = {r["rid"]: r for r in d["reports"]}
    shel = {x["sid"]: x for x in d["shelter"]}
    from shelterdesk.gen import HAIR
    hair_words = [w for v in HAIR.values() for w in v]
    hair_count = lambda t: sum(1 for part in t.split(", ") if part in hair_words)
    comp = {tuple(sorted(e)) for e in d["companions_shelter"]}
    pairs = []
    for x in d["reports"]:
        if not truth.get(x["rid"]): continue
        x_sids, _ = m.ranking_for(x["rid"], 3)
        if not x_sids or truth[x["rid"]] not in x_sids: continue
        for rid in m.relatives(x["rid"]):
            y = rep[rid]
            if not truth.get(rid): continue
            if tuple(sorted((truth[x["rid"]], truth[rid]))) not in comp: continue
            sids, _ = m.ranking_for(rid, 10)
            if truth[rid] not in sids: continue
            before = sids.index(truth[rid]) + 1
            if before < 2: continue
            sh_y = shel[truth[rid]]
            story = (2 * bool(x["name"]) + (x_sids[0] == truth[x["rid"]]) + (y["age"] <= 10) + (sh_y["name"] is None)
                     + (x["age"] >= 60) + (x["sex"] == "f") - 2 * (hair_count(x["description"]) > 1) - 2 * (hair_count(y["description"]) > 1))
            pairs.append((story, before, x["rid"], rid))
    pairs.sort(reverse=True)
    print("candidate pairs", len(pairs))
    for story, before, xr, yr in pairs[:12]:
        m2 = Matcher(d); m2.build_candidates(); m2.propagate()
        m2.confirm(xr, truth[xr], rerank=True)
        sids, _ = m2.ranking_for(yr, 10)
        after = sids.index(truth[yr]) + 1 if truth[yr] in sids else None
        print(story, before, "->", after, rep[xr]["age"], rep[xr]["sex"], rep[yr]["age"], rep[yr]["name"])
        if after == 1:
            d["featured"] = {"first_rid": xr, "relative_rid": yr, "relative_rank_before": before, "relative_rank_after": after}
            print("featured", d["featured"]); print(" ", rep[xr]["name"], rep[xr]["description"]); print(" ", rep[yr]["name"], rep[yr]["description"])
            break
    json.dump(d, open(out, "w"))
    print("wrote", out, "reports", len(d["reports"]), "shelter", len(d["shelter"]))


if __name__ == "__main__":
    main()
