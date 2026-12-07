"""Ask the saved store questions over MCP, the way an AI host would, and check the answers.

Spawns `relate serve --mcp stdio --database data/shelterdesk.rl --read-only` (the Relate CLI,
https://github.com/relatedb/relate#install), speaks JSON-RPC to it on stdin/stdout, and checks:
the server offers no write tool, a write is refused, the answers match the graph, and the file
is unchanged afterwards. Standard library only.

    RELATE_TELEMETRY=0 python tools/mcp_check.py [path/to/relate]
"""
import hashlib, json, os, subprocess, sys

ROOT = os.path.join(os.path.dirname(__file__), "..")
STORE = os.path.join(ROOT, "data", "shelterdesk.rl")

# Questions a desk supervisor might ask an assistant. Each is one read-only Cypher statement.
TOP_MATCHES = """MATCH (r:Report {rid: $rid})-[c:CANDIDATE]->(s:Shelter)
RETURN s.sid AS sid, s.site AS site, round(c.base, 3) AS fused, round(c.score, 3) AS after_relatives, c.why AS why
ORDER BY c.score DESC, sid LIMIT 3"""
FAMILY_SUPPORT = """MATCH (r:Report {rid: $rid})-[:RELATIVE]-(r2:Report)-[c2:CANDIDATE]->(s2:Shelter)-[:COMPANION]-(s:Shelter)
WHERE c2.base >= 0.8 AND (r)-[:CANDIDATE]->(s)
RETURN r2.rid AS relative, s2.sid AS relative_at, s.sid AS arrived_with, round(c2.base, 3) AS relative_score
ORDER BY relative_score DESC LIMIT 5"""


def sha(p):
    return hashlib.sha256(open(p, "rb").read()).hexdigest()


def main(relate_bin="relate"):
    before = sha(STORE)
    env = dict(os.environ, RELATE_TELEMETRY=os.environ.get("RELATE_TELEMETRY", "0"))
    p = subprocess.Popen([relate_bin, "serve", "--mcp", "stdio", "--database", STORE, "--read-only"],
                         stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, env=env)
    n = 0

    def call(method, params=None, notify=False):
        nonlocal n
        msg = {"jsonrpc": "2.0", "method": method, "params": params or {}}
        if not notify:
            n += 1; msg["id"] = n
        p.stdin.write(json.dumps(msg) + "\n"); p.stdin.flush()
        if notify: return None
        return json.loads(p.stdout.readline())["result"]

    def tool(name, args):
        res = call("tools/call", {"name": name, "arguments": args})
        text = res["content"][0]["text"]
        return res["isError"], (text if res["isError"] else json.loads(text))

    info = call("initialize", {"protocolVersion": "2024-11-05", "capabilities": {}, "clientInfo": {"name": "shelterdesk-check", "version": "1"}})
    call("notifications/initialized", notify=True)
    tools = sorted(t["name"] for t in call("tools/list")["tools"])
    print("server:", info["serverInfo"]["name"], info["serverInfo"]["version"], "| tools:", ", ".join(tools))
    assert "write_cypher" not in tools, "read-only server must not offer write_cypher"

    err, schema = tool("get_schema", {"sample_size": -1})
    assert not err
    print("schema:", {k: v["count"] for k, v in schema.items()})
    assert schema["Report"]["count"] > 0 and schema["Shelter"]["count"] > 0 and "CANDIDATE" in json.dumps(schema)

    d = json.load(open(os.path.join(ROOT, "data", "demo.json"), encoding="utf8"))
    f = d["featured"]
    for rid in (f["first_rid"], f["relative_rid"]):
        err, out = tool("read_cypher", {"statement": TOP_MATCHES, "parameters": {"rid": rid}})
        assert not err and out["rows"], out
        print(f"\nTop matches for {rid}:")
        for row in out["rows"]: print("  ", row)
    err, out = tool("read_cypher", {"statement": FAMILY_SUPPORT, "parameters": {"rid": f["relative_rid"]}})
    assert not err
    print(f"\nFamily evidence for {f['relative_rid']}:")
    for row in out["rows"]: print("  ", row)
    assert out["rows"], "the featured child should have support from a relative"

    err, msg = tool("read_cypher", {"statement": "MATCH (c:CANDIDATE) DETACH DELETE c"})
    assert err, "a write must be refused"
    print("\nwrite refused:", msg)

    p.stdin.close(); p.wait(timeout=30)
    assert sha(STORE) == before, "store changed"
    print("store unchanged: ok")


if __name__ == "__main__":
    main(*sys.argv[1:])
