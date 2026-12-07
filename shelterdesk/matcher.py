"""Load the synthetic registries into Relate and match reports to shelter records."""
import json, os, re, time
import numpy as np
import relate
from .embedder import Embedder

Q = os.path.join(os.path.dirname(__file__), "..", "queries")
STOP = set("a an and the of in on with at to is are was were has have had wearing wears about approximately around very his her".split())


def read_q(name):
    return open(os.path.join(Q, name), encoding="utf8").read()


def tokens(text):
    return [t for t in re.findall(r"[a-z0-9]+", (text or "").lower()) if t and t not in STOP]


def desc_query(text):
    return " ".join(tokens(text)) or "unknown"


def age_tolerance(age):
    """Shelter staff estimate age; allow a wider band for older people."""
    return max(4, int(0.3 * age + 0.5))  # same as JavaScript Math.round


def name_query(first, last):
    ts = tokens(" ".join(x for x in (first, last) if x))
    return " ".join(t + "~" for t in ts if len(t) > 2)


class Matcher:
    def __init__(self, data, embedder=None, database=":memory:"):
        """database: ":memory:" (benchmark, tests) or a path such as data/shelterdesk.rl (a single-file store)."""
        self.data = data
        self.emb = embedder or Embedder()
        self.db = relate.Connection(database)
        self._load()

    def run(self, q, params=None):
        return self.db.execute(q, params).fetchall()

    def _load(self):
        for stmt in read_q("schema.cypher").split(";"):
            if stmt.strip(): self.db.execute(stmt)
        d = self.data
        rows = []
        for s in d["shelter"]:
            rows.append({"sid": s["sid"], "name": s["name"] or "", "last": s["last"] or "", "description": s["description"], "x": s["x"], "y": s["y"],
                         "site": s["site"], "sex": s["sex"], "age": s["age"], "emb": self.emb.embed(s["description"]).tolist()})
        for i in range(0, len(rows), 1000):
            self.run("""UNWIND $rows AS r CREATE (:Shelter {sid: r.sid, name: r.name, last: r.last, description: r.description,
                        loc: point({x: r.x, y: r.y}), site: r.site, sex: r.sex, age: r.age, embedding: vector(r.emb, 256, FLOAT32)})""", {"rows": rows[i:i + 1000]})
        rows = []
        for r in d["reports"]:
            rows.append({"rid": r["rid"], "name": r["name"] or "", "last": r["last"] or "", "description": r["description"], "x": r["x"], "y": r["y"],
                         "emb": self.emb.embed(r["description"]).tolist()})
        for i in range(0, len(rows), 1000):
            self.run("""UNWIND $rows AS r CREATE (:Report {rid: r.rid, name: r.name, last: r.last, description: r.description,
                        loc: point({x: r.x, y: r.y}), embedding: vector(r.emb, 256, FLOAT32)})""", {"rows": rows[i:i + 1000]})
        for i in range(0, len(d["companions_shelter"]), 2000):
            self.run("UNWIND $e AS e MATCH (a:Shelter {sid: e[0]}), (b:Shelter {sid: e[1]}) CREATE (a)-[:COMPANION]->(b)", {"e": d["companions_shelter"][i:i + 2000]})
        for i in range(0, len(d["relatives_reports"]), 2000):
            self.run("UNWIND $e AS e MATCH (a:Report {rid: e[0]}), (b:Report {rid: e[1]}) CREATE (a)-[:RELATIVE]->(b)", {"e": d["relatives_reports"][i:i + 2000]})

    def candidates(self, report, k=40, top=15, radius=6000.0, use_name=True):
        named = bool(report["name"]) and use_name
        qfile = "candidates_named.cypher" if named else "candidates_noname.cypher"
        p = {"v": self.emb.embed(report["description"]).tolist(), "desc_q": desc_query(report["description"]),
             "x": report["x"], "y": report["y"], "radius": radius, "k": k, "top": top,
             "sex": report["sex"], "age": report["age"], "age_tol": age_tolerance(report["age"])}
        if named: p["name_q"] = name_query(report["name"], report["last"]) or "zzzz"
        return self.run(read_q(qfile), p)

    def build_candidates(self, k=40, top=15, radius=6000.0, use_name=True, limit=None):
        """Stage 1: store each report's fused candidates as CANDIDATE edges with a normalised base score."""
        reports = self.data["reports"][:limit] if limit else self.data["reports"]
        batch = []
        for r in reports:
            res = self.candidates(r, k, top, radius, use_name)
            if not res: continue
            m = max(x["rrf"] for x in res)
            for x in res:
                batch.append({"rid": r["rid"], "sid": x["sid"], "base": x["rrf"] / m, "why": x["why"]})
        for i in range(0, len(batch), 2000):
            self.run("""UNWIND $b AS b MATCH (r:Report {rid: b.rid}), (s:Shelter {sid: b.sid})
                        CREATE (r)-[:CANDIDATE {base: b.base, score: b.base, next: b.base, expanded: false, why: b.why}]->(s)""", {"b": batch[i:i + 2000]})
        return len(batch)

    def propagate(self, w=0.25, rounds=1, rids=None, expand=False, min_score=0.9, min_support=0.8):
        if expand:
            self.run(read_q("expand.cypher"), {"min_score": min_score})
        self.run("MATCH (r:Report)-[c:CANDIDATE]->() WHERE size($rids) = 0 OR r.rid IN $rids SET c.score = c.base", {"rids": rids or []})
        for _ in range(rounds):
            self.run(read_q("propagate.cypher"), {"w": w, "rids": rids or [], "min": min_support})
            self.run("MATCH (r:Report)-[c:CANDIDATE]->() WHERE size($rids) = 0 OR r.rid IN $rids SET c.score = c.next", {"rids": rids or []})

    def ranking(self):
        res = self.run("MATCH (r:Report)-[c:CANDIDATE]->(s:Shelter) RETURN r.rid AS rid, s.sid AS sid, c.score AS score ORDER BY rid, score DESC, sid")
        out = {}
        for x in res: out.setdefault(x["rid"], []).append(x["sid"])
        return out

    def ranking_for(self, rid, top=5):
        res = self.run("MATCH (r:Report {rid: $rid})-[c:CANDIDATE]->(s:Shelter) WHERE c.score > 0 RETURN s.sid AS sid, c.score AS score ORDER BY score DESC, sid LIMIT $top", {"rid": rid, "top": top})
        return [x["sid"] for x in res], [x["score"] for x in res]

    def relatives(self, rid):
        return self.run(read_q("relatives.cypher"), {"rid": rid})[0]["rids"]

    def confirm(self, rid, sid, rerank=True, w=0.25, rounds=1, confirmed_score=2.0, min_support=0.8):
        """Record a confirmed match; mark the shelter record as taken; optionally re-rank the relatives."""
        self.run(read_q("confirm.cypher"), {"rid": rid, "sid": sid, "confirmed_score": confirmed_score})
        self.run(read_q("taken.cypher"), {"rid": rid, "sid": sid})
        if rerank:
            rel = self.relatives(rid)
            if rel:
                for _ in range(rounds):
                    self.run(read_q("propagate.cypher"), {"w": w, "rids": rel, "min": min_support})
                    self.run("MATCH (r:Report)-[c:CANDIDATE]->() WHERE r.rid IN $rids AND coalesce(c.confirmed, false) = false AND c.base > 0 SET c.score = c.next", {"rids": rel})
