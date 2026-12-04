// Shelter Desk browser app. Everything runs in this tab: Relate (WebAssembly), the text embedder,
// and the same Cypher files the Python benchmark uses (queries/*.cypher).
import init, { RelateDb } from "./vendor/relate-wasm/relate.js";
import { createEmbedder } from "./embedder.js";
import { createGraphView } from "./graphview.js";

// Where the shared files (queries/, shelterdesk/assets/, data/) live, relative to this script.
// "../" in the repo; a flat build (tools/build_static.py) sets <meta name="data-root" content="./">.
const ROOT = new URL(document.querySelector('meta[name="data-root"]')?.content || "../", import.meta.url);
const $ = (id) => document.getElementById(id);
const status = (t) => { $("status").textContent = t; };
const STOP = new Set("a an and the of in on with at to is are was were has have had wearing wears about approximately around very his her found near last seen".split(" "));
const W = 0.25, ROUNDS = 1, MIN_SUPPORT = 0.8, CONFIRMED_SCORE = 2.0;

let db, emb, data, Q = {}, extent = 20000;
let current = null;          // { rid, report, family: [rid...] }
let lastSeen = null;         // { x, y, label } for free-text search
let freeCount = 0;
let showKey = false;
let graph = null;          // animated graph view (graphview.js)
const reportsById = new Map(), shelterById = new Map(), sitesName = [];

function run(q, params) {
  const r = JSON.parse(db.execute(q, params ? JSON.stringify(params) : null));
  if (r.error) throw new Error(r.error + "\n" + q.slice(0, 120));
  return r.rows;
}
const tokens = (t) => ((t || "").toLowerCase().match(/[a-z0-9]+/g) || []).filter((x) => !STOP.has(x));
const descQuery = (t) => tokens(t).join(" ") || "unknown";
const nameQuery = (first, last) => tokens([first, last].filter(Boolean).join(" ")).filter((t) => t.length > 2).map((t) => t + "~").join(" ");
const ageTolerance = (age) => Math.max(4, Math.round(0.3 * age));
const fullName = (p) => p.name ? `${p.name} ${p.last || ""}`.trim() : p.last ? `(first name unknown) ${p.last}` : "Name unknown";
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

async function boot() {
  const t0 = performance.now();
  status("Starting Relate (WebAssembly)…");
  await init(new URL("./vendor/relate-wasm/relate_bg.wasm", import.meta.url));
  db = new RelateDb();
  status("Loading the text embedder…");
  emb = await createEmbedder(async (n, kind) => {
    const r = await fetch(new URL("shelterdesk/assets/" + n, ROOT));
    return kind === "bin" ? r.arrayBuffer() : r.text();
  });
  for (const n of ["schema", "candidates_named", "candidates_noname", "propagate", "confirm", "taken", "relatives", "explain", "place_lookup"]) {
    Q[n] = await (await fetch(new URL(`queries/${n}.cypher`, ROOT))).text();
  }
  status("Loading synthetic registries…");
  data = await (await fetch(new URL("data/demo.json", ROOT))).json();
  extent = data.extent_m;
  data.site_names.forEach((n, i) => (sitesName[i] = n));
  for (const s of Q.schema.split(";")) if (s.trim()) run(s);
  run("CREATE FULLTEXT INDEX place_name IF NOT EXISTS FOR (p:Place) ON EACH [p.name]");
  run("UNWIND $rows AS r CREATE (:Place {name: r.name, loc: point({x: r.x, y: r.y})})", { rows: data.landmarks });
  const sh = data.shelter.map((s) => ({ ...s, name: s.name || "", last: s.last || "", emb: emb.embed(s.description) }));
  sh.forEach((s) => shelterById.set(s.sid, s));
  for (let i = 0; i < sh.length; i += 500) run(`UNWIND $rows AS r CREATE (:Shelter {sid: r.sid, name: r.name, last: r.last, description: r.description,
      loc: point({x: r.x, y: r.y}), site: r.site, sex: r.sex, age: r.age, embedding: vector(r.emb, 256, FLOAT32)})`, { rows: sh.slice(i, i + 500) });
  const rp = data.reports.map((r) => ({ ...r, name: r.name || "", last: r.last || "", emb: emb.embed(r.description) }));
  rp.forEach((r) => reportsById.set(r.rid, r));
  for (let i = 0; i < rp.length; i += 500) run(`UNWIND $rows AS r CREATE (:Report {rid: r.rid, name: r.name, last: r.last, description: r.description,
      loc: point({x: r.x, y: r.y}), sex: r.sex, age: r.age, embedding: vector(r.emb, 256, FLOAT32)})`, { rows: rp.slice(i, i + 500) });
  run("UNWIND $e AS e MATCH (a:Shelter {sid: e[0]}), (b:Shelter {sid: e[1]}) CREATE (a)-[:COMPANION]->(b)", { e: data.companions_shelter });
  run("UNWIND $e AS e MATCH (a:Report {rid: e[0]}), (b:Report {rid: e[1]}) CREATE (a)-[:RELATIVE]->(b)", { e: data.relatives_reports });
  const ms = Math.round(performance.now() - t0);
  status(`Ready: ${rp.length} family reports, ${sh.length} shelter records, loaded in ${ms} ms. Offline, no key.`);
  renderReportList("");
  drawMap();
  wire();
  if (data.featured) $("report-filter").placeholder = `try ${data.featured.first_rid}`;
}

// ---------- matching ----------
function candidates(report) {
  const named = !!report.name;
  const p = { v: report.emb, desc_q: descQuery(report.description), x: report.x, y: report.y, radius: 6000.0, k: 40, top: 15,
    sex: report.sex, age: report.age, age_tol: ageTolerance(report.age) };
  if (named) p.name_q = nameQuery(report.name, report.last) || "zzzz";
  return { rows: run(named ? Q.candidates_named : Q.candidates_noname, p), query: named ? Q.candidates_named : Q.candidates_noname, params: p };
}

function buildFor(rids) {
  let lastQuery = null;
  for (const rid of rids) {
    run("MATCH (r:Report {rid: $rid})-[c:CANDIDATE]->() WHERE coalesce(c.confirmed, false) = false DELETE c", { rid });
    if (run("MATCH (r:Report {rid: $rid})-[c:CANDIDATE {confirmed: true}]->() RETURN count(c) AS n", { rid })[0].n > 0) continue;
    const res = candidates(reportsById.get(rid));
    if (rid === rids[0]) lastQuery = res;
    if (!res.rows.length) continue;
    const m = Math.max(...res.rows.map((x) => x.rrf));
    run(`UNWIND $b AS b MATCH (r:Report {rid: $rid}), (s:Shelter {sid: b.sid})
         WHERE NOT (r)-[:CANDIDATE]->(s)
         CREATE (r)-[:CANDIDATE {base: b.base, score: b.base, next: b.base, expanded: false, why: b.why}]->(s)`,
      { rid, b: res.rows.map((x) => ({ sid: x.sid, base: x.rrf / m, why: x.why })) });
  }
  rerank(rids);
  return lastQuery;
}

function rerank(rids) {
  if (!rids.length) return;
  run("MATCH (r:Report)-[c:CANDIDATE]->() WHERE r.rid IN $rids AND coalesce(c.confirmed, false) = false AND c.base > 0 SET c.score = c.base", { rids });
  for (let i = 0; i < ROUNDS; i++) {
    run(Q.propagate, { w: W, rids, min: MIN_SUPPORT });
    run("MATCH (r:Report)-[c:CANDIDATE]->() WHERE r.rid IN $rids AND coalesce(c.confirmed, false) = false AND c.base > 0 SET c.score = c.next", { rids });
  }
}

function ranking(rid, top = 5) {
  return run(`MATCH (r:Report {rid: $rid})-[c:CANDIDATE]->(s:Shelter) WHERE c.score > 0
    RETURN s.sid AS sid, c.score AS score, c.base AS base, coalesce(c.confirmed, false) AS confirmed, c.why AS why,
           point.distance(s.loc, r.loc) AS metres
    ORDER BY score DESC, sid LIMIT $top`, { rid, top });
}

function familyOf(rid) { return run(Q.relatives, { rid })[0].rids; }

// ---------- graph view model: every number comes from a Relate query ----------
const parseWhy = (why) => (why || []).map((w) => { const [ch, r] = w.split("#"); return [ch, +r]; });
function supportFor(rid, sid) {
  // Same rule as propagate.cypher: per relative, the best base score of a candidate that arrived with sid.
  const best = new Map();
  for (const e of run(Q.explain, { rid, sid, min_score: MIN_SUPPORT })) {
    const cur = best.get(e.relative_rid);
    if (!cur || e.score > cur.score) best.set(e.relative_rid, { via: e.via_sid, rel: e.relative_rid, relName: fullName(reportsById.get(e.relative_rid) || {}), score: e.score });
  }
  return [...best.values()];
}
function graphModel() {
  const r = current.report;
  const cands = ranking(current.rid, 5).map((c) => ({
    sid: c.sid, label: `${c.sid} · ${fullName(shelterById.get(c.sid))}`, base: c.base, score: c.score, confirmed: c.confirmed,
    why: parseWhy(c.why), isTrue: showKey && truthOf(current.rid) === c.sid, support: c.confirmed ? [] : supportFor(current.rid, c.sid),
  }));
  const relatives = current.family.slice(0, 4).map((rid) => {
    const rr = reportsById.get(rid);
    return { rid, label: `${rid} · ${fullName(rr)}`, sub: `${rr.sex === "f" ? "female" : "male"}, ${rr.age}`,
      cands: ranking(rid, 3).map((c) => ({ sid: c.sid, label: `${c.sid} · ${fullName(shelterById.get(c.sid))}`, base: c.base, score: c.score,
        confirmed: c.confirmed, isTrue: showKey && truthOf(rid) === c.sid })) };
  });
  const m = cands.map((c) => c.sid), rs = [...new Set(relatives.flatMap((x) => x.cands.map((c) => c.sid)))];
  const pairs = m.length && rs.length ? run(`MATCH (a:Shelter)-[:COMPANION]-(b:Shelter) WHERE a.sid IN $m AND b.sid IN $r
      RETURN DISTINCT a.sid AS a, b.sid AS b`, { m, r: rs }) : [];
  const companions = [];
  for (const p of pairs) for (const x of relatives) if (x.cands.some((c) => c.sid === p.b)) companions.push([p.a, x.rid, p.b]);
  return {
    report: { label: `${r.rid} · ${fullName(r)}`, sub: `${r.sex === "f" ? "female" : "male"}, about ${r.age}`, sub2: r.near ? `last seen near ${r.near}` : "", named: !!r.name },
    cands, relatives, companions, w: W, minSupport: MIN_SUPPORT,
  };
}
function showGraph(mode, extra) {
  $("graph-panel").hidden = false;
  if (!graph) graph = createGraphView($("graph"), $("graph-caption"));
  const model = graphModel();
  if (mode === "confirm") graph.playConfirm(model, extra.sid, extra.prevRanks);
  else if (mode === "static") graph.showStatic(model);
  else graph.playSearch(model);
}

// ---------- UI ----------
function renderReportList(filter) {
  const f = filter.trim().toLowerCase();
  const items = data.reports.filter((r) => !f || r.rid.toLowerCase() === f || (r.name || "").toLowerCase().includes(f) || r.description.toLowerCase().includes(f)).slice(0, 80);
  $("report-list").innerHTML = items.map((r) => `<li><button data-rid="${r.rid}"><span class="rid">${r.rid}</span> ${esc(fullName(r))}, ${r.sex === "f" ? "female" : "male"}, ${r.age}<br><span class="hint">${esc(r.description)}${r.near ? " · last seen near " + esc(r.near) : ""}</span></button></li>`).join("");
}

function openReport(rid) {
  const fam = familyOf(rid);
  const res = buildFor([rid, ...fam]);
  current = { rid, report: reportsById.get(rid), family: fam };
  current.prev = Object.fromEntries(fam.map((x) => [x, ranking(x, 5).map((c) => c.sid)]));
  showQuery(res);
  renderResults();
  renderFamily();
  drawMap();
  showGraph("search");
}

function freeSearch(ev) {
  ev.preventDefault();
  const text = $("desc").value.trim();
  if (!text) return;
  let x, y, label;
  const place = run(Q.place_lookup, { q: descQuery(text) })[0];
  if (lastSeen) ({ x, y, label } = lastSeen);
  else if (place && place.sc > 0.5) { x = place.x; y = place.y; label = place.name; }
  else { x = extent / 2; y = extent / 2; label = "town centre (no place given)"; }
  const name = $("name").value.trim();
  const rid = "Q" + ++freeCount;
  const r = { rid, name: name.split(" ")[0] || "", last: name.split(" ").slice(1).join(" "), description: text, x, y,
    sex: $("sex").value, age: +$("age").value || 30, emb: emb.embed(text), near: label };
  reportsById.set(rid, r);
  run(`CREATE (:Report {rid: $rid, name: $name, last: $last, description: $description, loc: point({x: $x, y: $y}), sex: $sex, age: $age,
       embedding: vector($emb, 256, FLOAT32)})`, r);
  $("place-hint").textContent = `Last seen: ${label}.`;
  const res = buildFor([rid]);
  current = { rid, report: r, family: [], prev: {} };
  showQuery(res);
  renderResults();
  renderFamily();
  drawMap();
  showGraph("search");
}

function showQuery(res) {
  if (!res) return;
  const p = { ...res.params, v: `[${res.params.v.length} numbers]` };
  $("query-text").textContent = res.query + "\n\n// parameters\n" + JSON.stringify(p, null, 1);
}

function whyChips(c) {
  const chips = (c.why || []).map((w) => { const [ch, rk] = w.split("#"); return `<span class="chip">${ch} #${rk}</span>`; });
  const ev = run(Q.explain, { rid: current.rid, sid: c.sid, min_score: MIN_SUPPORT });
  for (const e of ev.slice(0, 2)) {
    const rel = reportsById.get(e.relative_rid);
    chips.push(`<span class="chip graph">arrived with ${e.via_sid}, ${e.confirmed ? "confirmed" : "likely"} match for relative ${esc(rel?.name || e.relative_rid)}</span>`);
  }
  return chips.join("");
}

function truthOf(rid) { return data.truth[rid]; }

function renderResults() {
  const r = current.report;
  $("query-summary").innerHTML = `${esc(r.rid)}: ${esc(fullName(r))}, ${r.sex === "f" ? "female" : "male"}, about ${r.age} · <em>${esc(r.description)}</em>`;
  const list = ranking(current.rid, 5);
  if (!list.length) { $("results").innerHTML = `<li class="hint">No candidates. Try a different description or place.</li>`; return; }
  $("results").innerHTML = list.map((c, i) => {
    const s = shelterById.get(c.sid);
    const isTrue = showKey && truthOf(current.rid) === c.sid;
    return `<li class="card ${c.confirmed ? "confirmed" : ""}" data-sid="${c.sid}">
      <span class="rank">#${i + 1}</span>
      <h3>${esc(fullName(s))} <span class="meta">· ${c.sid}</span></h3>
      <div class="meta">${s.sex === "f" ? "female" : "male"}, staff estimate ${s.age} · ${esc(sitesName[s.site] || "shelter " + s.site)} · found ${(c.metres / 1000).toFixed(1)} km from last-seen point</div>
      <div class="desc">${esc(s.description)}</div>
      <div class="chips">${whyChips(c)}</div>
      ${isTrue ? `<div class="chip graph">answer key: true match</div>` : ""}
      <div class="actions">${c.confirmed ? "<strong>Confirmed</strong>" : `<button data-confirm="${c.sid}" class="primary">Confirm: this is the person</button>`}</div>
    </li>`;
  }).join("");
}

function renderFamily(moved) {
  if (!current.family.length) {
    $("family").innerHTML = `<p class="hint">${current.rid.startsWith("Q") ? "A typed search has no family links yet. Open a family report to see relatives re-rank." : "No relatives reported."}</p>`;
    return;
  }
  // After a confirmation, show the relatives whose list changed first.
  const changed = (rid) => { const now = ranking(rid, 5).map((c) => c.sid), was = current.prev[rid] || []; return moved && now.join() !== was.join() ? 0 : 1; };
  const order = [...current.family].sort((a, b) => changed(a) - changed(b));
  $("family").innerHTML = order.map((rid) => {
    const r = reportsById.get(rid);
    const list = ranking(rid, 5);
    const prev = (moved && current.prev[rid]) || [];
    return `<div class="rel"><h3>${esc(fullName(r))} <span class="hint">${rid}, ${r.sex === "f" ? "female" : "male"}, ${r.age}</span></h3>
      <div class="hint">${esc(r.description)}</div>
      <ol>${list.map((c, i) => {
        const s = shelterById.get(c.sid);
        const was = prev.indexOf(c.sid);
        const mv = moved && was >= 0 && was !== i ? `<span class="move ${was > i ? "up" : "down"}">${was > i ? "▲" : "▼"} was #${was + 1}</span>` : moved && was < 0 ? `<span class="move up">▲ new</span>` : "";
        const key = showKey && truthOf(rid) === c.sid ? " · <strong>answer key</strong>" : "";
        return `<li>${c.sid} ${esc(fullName(s))} · ${esc(sitesName[s.site] || "")} ${c.confirmed ? "· <strong>confirmed</strong>" : ""} ${mv}${key}</li>`;
      }).join("")}</ol>
      <button data-open="${rid}">Open</button></div>`;
  }).join("");
}

function confirm(sid) {
  const rid = current.rid;
  const prevRanks = Object.fromEntries(current.family.map((x) => [x, ranking(x, 10).map((c) => c.sid)]));
  current.prev = Object.fromEntries(current.family.map((x) => [x, ranking(x, 5).map((c) => c.sid)]));
  run(Q.confirm, { rid, sid, confirmed_score: CONFIRMED_SCORE });
  run(Q.taken, { rid, sid });
  rerank(current.family);
  renderResults();
  renderFamily(true);
  drawMap();
  showGraph("confirm", { sid, prevRanks });
  status(`Confirmed ${rid} = ${sid}. Relatives re-ranked through the graph.`);
}

function drawMap() {
  const k = 400 / extent, X = (x) => (x * k).toFixed(1), Y = (y) => (400 - y * k).toFixed(1);
  let s = `<path d="M0,${Y(extent * 0.55)} C120,${Y(extent * 0.45)} 260,${Y(extent * 0.7)} 400,${Y(extent * 0.6)}" stroke="#9cc3e6" stroke-width="8" fill="none"/>`;
  for (const l of data.landmarks) s += `<rect x="${X(l.x) - 3}" y="${Y(l.y) - 3}" width="6" height="6" fill="#6b7280"/><text x="${+X(l.x) + 5}" y="${+Y(l.y) + 4}" font-size="9" fill="#374151">${esc(l.name)}</text>`;
  data.sites.forEach(([x, y], i) => { s += `<path d="M${+X(x) - 5},${+Y(y) + 4} l5,-8 l5,8 z" fill="#0b6e4f"/><text x="${+X(x) + 6}" y="${+Y(y) + 4}" font-size="8" fill="#0b6e4f">${String.fromCharCode(65 + i)}</text>`; });
  if (current) {
    const r = current.report;
    ranking(current.rid, 5).forEach((c, i) => { const sh = shelterById.get(c.sid); s += `<circle cx="${X(sh.x)}" cy="${Y(sh.y)}" r="7" fill="${c.confirmed ? "#0b6e4f" : "#f59e0b"}" opacity=".85"/><text x="${+X(sh.x) - 3}" y="${+Y(sh.y) + 3}" font-size="9" fill="#fff">${i + 1}</text>`; });
    s += `<circle cx="${X(r.x)}" cy="${Y(r.y)}" r="6" fill="#b91c1c"/><text x="${+X(r.x) + 8}" y="${+Y(r.y) - 6}" font-size="10" fill="#b91c1c">last seen</text>`;
  } else if (lastSeen) {
    s += `<circle cx="${X(lastSeen.x)}" cy="${Y(lastSeen.y)}" r="6" fill="#b91c1c"/>`;
  }
  $("map").innerHTML = s;
}

function wire() {
  $("free-form").addEventListener("submit", freeSearch);
  $("report-filter").addEventListener("input", (e) => renderReportList(e.target.value));
  $("report-list").addEventListener("click", (e) => { const b = e.target.closest("button[data-rid]"); if (b) openReport(b.dataset.rid); });
  $("results").addEventListener("click", (e) => { const b = e.target.closest("button[data-confirm]"); if (b) confirm(b.dataset.confirm); });
  $("family").addEventListener("click", (e) => { const b = e.target.closest("button[data-open]"); if (b) openReport(b.dataset.open); });
  const tab = (free) => { $("tab-free").setAttribute("aria-selected", free); $("tab-reports").setAttribute("aria-selected", !free); $("free-form").hidden = !free; $("reports-view").hidden = free; };
  $("tab-free").addEventListener("click", () => tab(true));
  $("tab-reports").addEventListener("click", () => tab(false));
  $("map").addEventListener("click", (e) => {
    const pt = $("map").getBoundingClientRect();
    const x = ((e.clientX - pt.left) / pt.width) * extent, y = (1 - (e.clientY - pt.top) / pt.height) * extent;
    lastSeen = { x, y, label: `map point (${(x / 1000).toFixed(1)} km, ${(y / 1000).toFixed(1)} km)` };
    $("place-hint").textContent = `Last seen: ${lastSeen.label}.`;
    if (!current) drawMap();
  });
  $("desc").addEventListener("input", guessSexAge);
  const key = document.createElement("label");
  key.innerHTML = `<input type="checkbox" id="key" style="width:auto"> Show answer key (synthetic data only)`;
  $("results-panel").appendChild(key);
  $("key").addEventListener("change", (e) => { showKey = e.target.checked; if (current) { renderResults(); renderFamily(); showGraph("static"); } });
  $("graph-replay").addEventListener("click", () => graph && graph.replay());
  $("graph-hide").addEventListener("click", () => { const b = $("graph-body"); b.hidden = !b.hidden; $("graph-hide").textContent = b.hidden ? "Show" : "Hide"; });
}

function guessSexAge() {
  const t = $("desc").value.toLowerCase();
  if (/\b(woman|lady|girl|female|mother|grandmother|daughter|she|her)\b/.test(t)) $("sex").value = "f";
  else if (/\b(man|gentleman|boy|male|father|grandfather|son|he|his)\b/.test(t)) $("sex").value = "m";
  const n = t.match(/\b(\d{1,3})\b/);
  if (n) $("age").value = n[1];
  else if (/\b(elderly|old|senior)\b/.test(t)) $("age").value = 75;
  else if (/\b(baby|toddler|infant)\b/.test(t)) $("age").value = 1;
}

boot().catch((e) => { status("Error: " + e.message); console.error(e); });
