"""Core-path tests: embedder, generator, matcher, confirm, and a 'break it' check that the
graph step is what improves the ranking. Run: python -m pytest -q tests"""
import os, sys
import numpy as np
import pytest
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from shelterdesk.embedder import Embedder
from shelterdesk.gen import generate
from shelterdesk.matcher import Matcher, name_query, desc_query, age_tolerance


@pytest.fixture(scope="module")
def emb():
    return Embedder()


@pytest.fixture(scope="module")
def small():
    d = generate(80, seed=3)
    m = Matcher(d)
    m.build_candidates()
    return d, m


def top1(rank, truth):
    t = {k: v for k, v in truth.items() if v}
    return sum(rank.get(r, [None])[0] == s for r, s in t.items()) / len(t)


def test_embedder_normalised_and_meaningful(emb):
    a, b, c = (emb.embed(x) for x in ("old man with a white beard and a walking stick",
                                     "elderly gentleman, grey beard, uses a cane",
                                     "baby girl holding a pink toy"))
    assert a.shape == (256,) and abs(np.linalg.norm(a) - 1) < 1e-5
    assert float(a @ b) > float(a @ c)


def test_query_helpers():
    assert name_query("Anita", "Sharma") == "anita~ sharma~"
    assert name_query("Al", None) == ""            # too short for a fuzzy term
    assert desc_query("") == "unknown"
    assert age_tolerance(2) == 4 and age_tolerance(70) == 21


def test_generator_is_deterministic_and_consistent():
    d1, d2 = generate(40, seed=5), generate(40, seed=5)
    assert d1["truth"] == d2["truth"] and d1["reports"] == d2["reports"]
    sids = {s["sid"] for s in d1["shelter"]}
    assert all(v is None or v in sids for v in d1["truth"].values())
    for r in d1["reports"]:                       # children's descriptions stay realistic
        if r["age"] < 10:
            parts = [x.strip() for x in r["description"].split(",")]
            assert not set(parts) & {"tall", "short", "petite", "tall build", "small build"}, r["description"]


def test_candidates_respect_sex_and_age(small):
    d, m = small
    sh = {s["sid"]: s for s in d["shelter"]}
    for r in d["reports"][:30]:
        for x in m.candidates(r):
            s = sh[x["sid"]]
            assert s["sex"] == r["sex"] and abs(s["age"] - r["age"]) <= age_tolerance(r["age"])


def test_true_match_usually_in_top3(small):
    d, m = small
    rank = m.ranking()
    t = {k: v for k, v in d["truth"].items() if v}
    hits = sum(s in rank.get(r, [])[:3] for r, s in t.items()) / len(t)
    assert hits > 0.7


def test_confirm_takes_record_and_reranks_relatives(small):
    d, m = small
    m.propagate()
    rid = next(r for r, s in d["truth"].items() if s and m.relatives(r))
    sid = d["truth"][rid]
    m.confirm(rid, sid)
    sids, scores = m.ranking_for(rid)
    assert sids[0] == sid and scores[0] == 2.0 and len(sids) == 1
    others = m.run("MATCH (r:Report)-[c:CANDIDATE]->(:Shelter {sid: $sid}) WHERE r.rid <> $rid AND c.score > 0 RETURN count(c) AS n", {"sid": sid, "rid": rid})
    assert others[0]["n"] == 0


def test_break_it_graph_step_is_what_helps():
    """Tuning seed: turning the graph step off (w = 0) must lose ranking quality.
    If someone breaks propagate.cypher, this fails."""
    d = generate(300, seed=1)
    m = Matcher(d); m.build_candidates()
    m.propagate(w=0.0); off = top1(m.ranking(), d["truth"])
    m.propagate(); on = top1(m.ranking(), d["truth"])
    assert on > off + 0.05, (off, on)


def test_descriptions_fit_the_person():
    d = generate(200, seed=9)
    for rec in d["reports"] + d["shelter"]:
        plist = [x.strip() for x in rec["description"].split(",")]
        parts = set(plist)
        assert len(parts) == len(plist), rec["description"]
        if rec["sex"] == "m":
            assert not parts & {"long skirt", "dark skirt", "ankle-length skirt", "pink dress", "rose frock", "yellow sari", "gold bangles"}, rec["description"]
        if rec["age"] >= 16:
            assert not parts & {"holding a toy", "carrying a teddy bear", "small stuffed toy"}, rec["description"]


STORE = os.path.join(os.path.dirname(__file__), "..", "data", "shelterdesk.rl")


@pytest.mark.skipif(not os.path.exists(STORE), reason="run `make store` first")
def test_saved_store_opens_read_only_and_explains_matches():
    import json, relate
    d = json.load(open(os.path.join(os.path.dirname(STORE), "demo.json"), encoding="utf8"))
    db = relate.connect(STORE, read_only=True)
    n = db.execute("MATCH (r:Report) RETURN count(r) AS n").fetchall()[0]["n"]
    assert n == len(d["reports"])
    rows = db.execute("MATCH (:Report {rid: $rid})-[c:CANDIDATE]->(s:Shelter) RETURN s.sid AS sid, c.why AS why ORDER BY c.score DESC LIMIT 1",
                      {"rid": d["featured"]["first_rid"]}).fetchall()
    assert rows and rows[0]["why"], "each stored candidate keeps the per-channel ranks behind it"
    db.close()
