"""Synthetic two-registry data with ground truth (no real people, no real places).

Registry R: reports filed by families about missing relatives.
Registry S: the shelter register (people found and registered by staff).
Ground truth: R[i].person_id == S[j].person_id for the same person.

Places are fictional: Cartesian points in metres on a 20 km x 20 km grid.
All names come from short generic lists; every record is invented.
"""
import json, math, random, sys

FIRST_F = "Priya Fatima Aisha Maria Elena Sofia Amina Lakshmi Zainab Olga Chen Mei Anita Grace Hannah Ruth Leila Noor Sara Yasmin Rosa Ingrid Nadia Kavita Thandi Ayesha Mariam Julia Ana Carmen".split()
FIRST_M = "Mohammed Ahmed Ali Omar Rahul Arjun Carlos Jose Ivan Dmitri Wei Jun Peter Samuel Daniel David Hassan Ibrahim Tariq Pavel Mateo Luca Kofi Sanjay Vikram Yusuf Mehmet Stefan Tomas Hugo".split()
LAST = "Menon Khan Silva Petrov Nguyen Okafor Haddad Rossi Schmidt Kowalski Patel Mendez Fernandez Ibrahim Chowdhury Larsen Costa Demir Tanaka Osei Abdi Hussain Novak Moreno Santos Verma Rahman Ivanov Kim Lopez".split()

HAIR = {
    "grey": ["grey hair", "gray hair", "silver hair", "white-grey hair", "greying hair"],
    "white": ["white hair", "snow-white hair", "grey-white hair"],
    "black": ["black hair", "dark hair", "jet black hair"],
    "brown": ["brown hair", "light brown hair", "chestnut hair"],
    "blonde": ["blonde hair", "fair hair", "light hair"],
}
TOPS = {
    ("red", "cardigan"): ["red cardigan", "maroon sweater", "red knitted jacket", "crimson cardigan"],
    ("blue", "shirt"): ["blue shirt", "navy shirt", "light blue shirt"],
    ("green", "jacket"): ["green jacket", "olive coat", "green raincoat"],
    ("yellow", "sari"): ["yellow sari", "mustard saree", "yellow cotton sari"],
    ("black", "hoodie"): ["black hoodie", "dark sweatshirt", "black pullover"],
    ("white", "kurta"): ["white kurta", "cream tunic", "white long shirt"],
    ("orange", "vest"): ["orange vest", "orange safety vest", "bright orange gilet"],
    ("pink", "dress"): ["pink dress", "rose frock", "light pink dress"],
    ("brown", "coat"): ["brown coat", "tan overcoat", "brown winter coat"],
    ("grey", "tshirt"): ["grey t-shirt", "gray tee", "grey cotton shirt"],
}
BOTTOMS = {
    "jeans": ["blue jeans", "denim trousers", "jeans"],
    "skirt": ["long skirt", "dark skirt", "ankle-length skirt"],
    "trousers": ["black trousers", "dark pants", "black slacks"],
    "shorts": ["khaki shorts", "short trousers", "beige shorts"],
}
FEATURES = {
    "glasses": ["glasses", "spectacles", "wears glasses"],
    "stick": ["walking stick", "uses a cane", "walks with a stick"],
    "limp": ["limps on left leg", "limping", "hurt left leg"],
    "scar": ["scar on chin", "small chin scar", "scar under lip"],
    "beard": ["short beard", "full beard", "grey stubble"],
    "cap": ["wearing a cap", "baseball cap", "woollen hat"],
    "bag": ["carrying a small backpack", "red backpack", "shoulder bag"],
    "bangles": ["bangles on both wrists", "gold bangles", "bracelets"],
    "toy": ["holding a toy", "carrying a teddy bear", "small stuffed toy"],
}
HEIGHT = {"tall": ["tall", "above average height", "tall build"], "short": ["short", "petite", "small build"], "avg": ["medium height", "average height", "medium build"]}


def age_words(age, sex, rng):
    if age < 4: opts = ["toddler", "very small child", "baby about %d" % max(1, age)]
    elif age < 13: opts = ["child about %d years old" % age, "%s of %d" % ("girl" if sex == "f" else "boy", age), "young %s age %d" % ("girl" if sex == "f" else "boy", age)]
    elif age < 20: opts = ["teenager", "%s about %d" % ("girl" if sex == "f" else "boy", age), "teen around %d" % age]
    elif age < 60: opts = ["%s about %d" % ("woman" if sex == "f" else "man", age), "adult %s in %s" % ("woman" if sex == "f" else "man", "her %ds" % (age // 10 * 10) if sex == "f" else "his %ds" % (age // 10 * 10)), "%s approximately %d" % ("lady" if sex == "f" else "gentleman", age)]
    else: opts = ["elderly %s" % ("woman" if sex == "f" else "man"), "old %s about %d" % ("lady" if sex == "f" else "man", age), "%s in %s seventies" % ("senior woman" if sex == "f" else "senior man", "her" if sex == "f" else "his")]
    return rng.choice(opts)


def spell_variant(name, rng, strength=1):
    subs = [("ph", "f"), ("f", "ph"), ("c", "k"), ("k", "c"), ("ee", "i"), ("i", "y"), ("y", "i"), ("ou", "u"), ("u", "oo"), ("sh", "s"), ("mm", "m"), ("m", "mm"), ("ah", "a"), ("a", "ah"), ("o", "u"), ("e", "a"), ("z", "s"), ("s", "z"), ("th", "t"), ("v", "w"), ("w", "v"), ("dh", "d")]
    n = name.lower()
    for _ in range(strength):
        cands = [(a, b) for a, b in subs if a in n]
        r = rng.random()
        if cands and r < 0.6:
            a, b = rng.choice(cands); i = n.find(a); n = n[:i] + b + n[i + len(a):]
        elif len(n) > 4 and r < 0.8:
            i = rng.randrange(1, len(n) - 1); n = n[:i] + n[i + 1:]
        elif len(n) > 3:
            i = rng.randrange(1, len(n) - 2); n = n[:i] + n[i + 1] + n[i] + n[i + 2:]
    return n.capitalize()


def make_person(pid, hid, sex, age, last, rng, home):
    first = rng.choice(FIRST_F if sex == "f" else FIRST_M)
    hair = "white" if age > 72 else ("grey" if age > 55 else rng.choice(["black", "brown", "blonde", "black"]))
    if age < 4: hair = rng.choice(["black", "brown", "blonde"])
    female_only_tops = {("yellow", "sari"), ("pink", "dress")}
    top = rng.choice([t for t in TOPS if sex == "f" or t not in female_only_tops])
    bottom = rng.choice([b for b in BOTTOMS if sex == "f" or b != "skirt"])
    adult_feats = [f for f in FEATURES if f != "toy" and (sex == "f" or f != "bangles")]
    feats = rng.sample(adult_feats, k=rng.choice([1, 2, 2, 3]))
    if age > 70 and rng.random() < 0.6 and "stick" not in feats: feats.append("stick")
    if sex == "f" and "beard" in feats: feats.remove("beard")
    if age < 10 and "toy" not in feats and rng.random() < 0.6: feats.append("toy")
    if age < 10:
        feats = [f for f in feats if f in ("toy", "bag", "cap", "scar")]
        if not feats: feats = ["toy"]
    if age < 4:
        feats = [f for f in feats if f in ("toy", "cap")] or ["toy"]
    # last seen: home plus movement
    ang, dist = rng.random() * 2 * math.pi, rng.random() * 3000
    ls = (home[0] + math.cos(ang) * dist, home[1] + math.sin(ang) * dist)
    return {"person_id": pid, "household": hid, "first": first, "last": last, "sex": sex, "age": age, "hair": hair, "top": top, "bottom": bottom,
            "features": feats, "height": rng.choice(list(HEIGHT)), "last_seen": ls}


def describe(p, rng, keep=0.7, error=0.08):
    parts = [age_words(p["age"], p["sex"], rng)]
    attrs = []
    attrs.append(rng.choice(HAIR[p["hair"]]))
    attrs.append(rng.choice(TOPS[p["top"]]))
    attrs.append(rng.choice(BOTTOMS[p["bottom"]]))
    if p["age"] >= 10: attrs.append(rng.choice(HEIGHT[p["height"]]))
    for f in p["features"]: attrs.append(rng.choice(FEATURES[f]))
    kept = [a for a in attrs if rng.random() < keep]
    if not kept: kept = [attrs[0]]
    if rng.random() < error:  # an observer's mistake
        tops = [v for k, v in TOPS.items() if p["sex"] == "f" or k not in {("yellow", "sari"), ("pink", "dress")}]
        wrong = rng.choice(rng.choice([tops[rng.randrange(len(tops))], list(HAIR.values())[rng.randrange(len(HAIR))]]))
        if wrong not in kept: kept.append(wrong)
    rng.shuffle(kept)
    return ", ".join(parts + kept)


def generate(n_households=1500, seed=7, p_report=0.85, p_shelter=0.7, extent=20000.0, name_missing_unusual=True):
    rng = random.Random(seed)
    persons, households = [], []
    pid = 0
    for h in range(n_households):
        last = rng.choice(LAST)
        home = (rng.random() * extent, rng.random() * extent)
        size = rng.choice([1, 2, 3, 3, 4, 4, 5, 6])
        members = []
        # generation structure: adults then children
        n_adults = 1 if size == 1 else rng.choice([1, 2, 2])
        elders = rng.random() < 0.3
        for k in range(size):
            if k < n_adults: age, sex = rng.randint(28, 58), ("f" if k == 0 else "m") if rng.random() < 0.85 else rng.choice("fm")
            elif elders and k == size - 1: age, sex = rng.randint(66, 88), rng.choice("fm")
            else: age, sex = rng.randint(1, 17), rng.choice("fm")
            p = make_person(pid, h, sex, age, last, rng, home)
            persons.append(p); members.append(pid); pid += 1
        households.append(members)

    reports, shelter = [], []
    shelter_site = [(rng.random() * extent, rng.random() * extent) for _ in range(12)]
    for hid, members in enumerate(households):
        reporter_ok = rng.random() < p_report
        in_shelter = [m for m in members if rng.random() < p_shelter]
        # companions: groups that arrived together at one site
        group_site = rng.randrange(len(shelter_site))
        for m in members:
            p = persons[m]
            if reporter_ok:
                nm = p["first"]; mode = "exact"
                r = rng.random()
                if r < 0.30: nm, mode = spell_variant(p["first"], rng, 1 + (rng.random() < 0.4)), "variant"
                elif r < 0.38: nm, mode = rng.choice(FIRST_F + FIRST_M), "wrong"
                elif r < 0.50 or p["age"] < 3: nm, mode = None, "missing"
                loc = (p["last_seen"][0] + rng.gauss(0, 400), p["last_seen"][1] + rng.gauss(0, 400))
                reports.append({"rid": "R%d" % len(reports), "person_id": m, "household": hid, "name": nm, "name_mode": mode,
                                "last": (p["last"] if rng.random() < 0.9 else spell_variant(p["last"], rng)),
                                "description": describe(p, rng, keep=0.7), "x": loc[0], "y": loc[1], "age": p["age"], "sex": p["sex"]})
            if m in in_shelter:
                nm, mode = p["first"], "exact"
                unnamed = p["age"] < 6 or p["age"] > 78 or rng.random() < 0.12
                if unnamed: nm, mode = None, "missing"
                elif rng.random() < 0.30: nm, mode = spell_variant(p["first"], rng, 1 + (rng.random() < 0.4)), "variant"
                loc = (p["last_seen"][0] + rng.gauss(0, 600), p["last_seen"][1] + rng.gauss(0, 600))
                site = group_site if rng.random() < 0.8 else rng.randrange(len(shelter_site))
                shelter.append({"sid": "S%d" % len(shelter), "person_id": m, "household": hid, "name": nm, "name_mode": mode,
                                "last": (p["last"] if (not unnamed and rng.random() < 0.8) else None),
                                "description": describe(p, rng, keep=0.65), "x": loc[0], "y": loc[1], "site": site,
                                "age": max(0, round(p["age"] + rng.gauss(0, 1 + 0.12 * p["age"]))), "sex": p["sex"],
                                "arrived_group": "H%d-%d" % (hid, site)})
    rel_r, rel_s = [], []
    by_h_r, by_h_s = {}, {}
    for r in reports: by_h_r.setdefault(r["household"], []).append(r["rid"])
    for s in shelter: by_h_s.setdefault(s["arrived_group"], []).append(s["sid"])
    for hid, ids in by_h_r.items():
        for i in range(len(ids)):
            for j in range(i + 1, len(ids)): rel_r.append([ids[i], ids[j]])
    for g, ids in by_h_s.items():
        for i in range(len(ids)):
            for j in range(i + 1, len(ids)):
                if rng.random() < 0.8: rel_s.append([ids[i], ids[j]])
    truth = {r["rid"]: next((s["sid"] for s in shelter if s["person_id"] == r["person_id"]), None) for r in reports} if len(shelter) < 5000 else None
    if truth is None:
        sid_by_p = {s["person_id"]: s["sid"] for s in shelter}
        truth = {r["rid"]: sid_by_p.get(r["person_id"]) for r in reports}
    return {"seed": seed, "extent_m": extent, "sites": shelter_site, "reports": reports, "shelter": shelter, "relatives_reports": rel_r, "companions_shelter": rel_s, "truth": truth}


if __name__ == "__main__":
    n = int(sys.argv[1]) if len(sys.argv) > 1 else 1500
    out = sys.argv[2] if len(sys.argv) > 2 else "data/synthetic.json"
    seed = int(sys.argv[3]) if len(sys.argv) > 3 else 7
    d = generate(n, seed=seed)
    json.dump(d, open(out, "w"))
    matched = sum(1 for v in d["truth"].values() if v)
    print("households", n, "reports", len(d["reports"]), "shelter", len(d["shelter"]), "matched pairs", matched,
          "rel_r", len(d["relatives_reports"]), "comp_s", len(d["companions_shelter"]))
