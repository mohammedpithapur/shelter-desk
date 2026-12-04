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
  status(`Ready · offline · ${rp.length} reports, ${sh.length} shelter records · loaded in ${(ms / 1000).toFixed(1)} s`);
  $("status").title = $("status").textContent;
  renderReportList("");
  drawMap();
  wire();
  if (data.featured) {
    const f = reportsById.get(data.featured.first_rid);
    $("demo-hint").textContent = `Opens ${fullName(f)}, ${f.age}, reported by her family. Her baby sister is registered at a shelter with no name.`;
  }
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
  if (!graph) graph = createGraphView($("graph"), $("graph-caption"));
  const model = graphModel();
  if (mode === "confirm") graph.playConfirm(model, extra.sid, extra.prevRanks);
  else if (mode === "static") graph.showStatic(model);
  else graph.playSearch(model);
}

// ---------- UI ----------
const sexWord = (x) => (x === "f" ? "female" : "male");
const reportLine = (r) => `${sexWord(r.sex)}, about ${r.age}${r.near ? " · last seen near " + r.near : ""}`;

function renderReportList(filter) {
  const f = filter.trim().toLowerCase();
  let items = data.reports.filter((r) => !f || r.rid.toLowerCase() === f || fullName(r).toLowerCase().includes(f) || r.description.toLowerCase().includes(f));
  if (!f && data.featured) items = [reportsById.get(data.featured.first_rid), ...items.filter((r) => r.rid !== data.featured.first_rid)];
  items = items.slice(0, 80);
  $("report-list").innerHTML = items.length ? items.map((r) => `<li><button data-rid="${r.rid}" ${current && current.rid === r.rid ? 'aria-current="true"' : ""}>
      <span class="nm">${esc(fullName(r))}</span><span class="rid">${r.rid}</span>${data.featured && r.rid === data.featured.first_rid ? ' <span class="badge">demo</span>' : ""}
      <span class="ds">${esc(sexWord(r.sex))}, ${r.age} · ${esc(r.description)}</span></button></li>`).join("")
    : `<li class="hint">No report matches “${esc(filter)}”.</li>`;
}

function showWorkspace() {
  $("welcome").hidden = true; $("person").hidden = false; $("views").hidden = false;
}

function renderPerson() {
  const r = current.report, typed = current.rid.startsWith("Q");
  $("person-kind").textContent = typed ? "Your description" : `Family report ${r.rid}`;
  $("person-name").textContent = typed ? (r.name ? fullName(r) : "Someone you described") : fullName(r);
  $("avatar").textContent = (r.name || r.last || "?").slice(0, 1).toUpperCase();
  $("person-facts").textContent = reportLine(r);
  $("query-summary").textContent = `“${r.description}”`;
  if (!current.family.length) {
    $("person-kin").innerHTML = typed ? `<span class="hint">A typed description has no family links.<br>Open a family report to see the graph re-rank relatives.</span>` : `<span class="hint">No relatives reported.</span>`;
    return;
  }
  $("person-kin").innerHTML = `<span class="hint">Also reported by this family</span><div class="kin-chips">${current.family.map((rid) => {
    const x = reportsById.get(rid); return `<button class="kin-chip" data-open="${rid}" aria-label="Open the report for ${esc(fullName(x))}">${esc(fullName(x))}, ${x.age}</button>`;
  }).join("")}</div>`;
}

function openReport(rid, view = "matches") {
  const fam = familyOf(rid);
  const res = buildFor([rid, ...fam]);
  current = { rid, report: reportsById.get(rid), family: fam };
  current.prev = Object.fromEntries(fam.map((x) => [x, ranking(x, 5).map((c) => c.sid)]));
  showWorkspace();
  showQuery(res);
  renderPerson();
  renderResults();
  renderFamily();
  drawMap();
  renderReportList($("report-filter").value);
  setView(view);
  showGraph("search");
  afterOpen(`Showing matches for ${fullName(current.report)} (${rid}).`);
}
function afterOpen(msg) {
  status(msg);
  $("matches-view").classList.toggle("solo", !current.family.length);
  if (matchMedia("(max-width: 1100px)").matches) $("workspace").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

function freeSearch(ev) {
  ev.preventDefault();
  const text = $("desc").value.trim();
  if (!text) { $("desc").focus(); $("place-hint").textContent = "Type a description first: who, what they wore, where they were last seen."; return; }
  let x, y, label;
  const place = run(Q.place_lookup, { q: descQuery(text) })[0];
  if (lastSeen) ({ x, y, label } = lastSeen);
  else if (place && place.sc > 0.5) { x = place.x; y = place.y; label = place.name; }
  else { x = extent / 2; y = extent / 2; label = "the town centre (no place given)"; }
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
  showWorkspace();
  showQuery(res);
  renderPerson();
  renderResults();
  renderFamily();
  drawMap();
  setView("matches");
  showGraph("search");
  afterOpen("Showing matches for your description.");
}

function showQuery(res) {
  if (!res) return;
  const p = { ...res.params, v: `[${res.params.v.length} numbers]` };
  $("query-text").textContent = res.query + "\n\n// parameters\n" + JSON.stringify(p, null, 1);
}

const CH_WORDS = { meaning: "similar description", words: "same words", spelling: "name spelling", place: "near last-seen place" };
function whyChips(c) {
  const chips = parseWhy(c.why).sort((a, b) => a[1] - b[1]).map(([ch, rk]) => `<span class="chip" title="${ch} search, rank ${rk}">${CH_WORDS[ch] || ch} · #${rk}</span>`);
  for (const sup of supportFor(current.rid, c.sid).slice(0, 2)) {
    chips.push(`<span class="chip graph" title="Arrived at the shelter together with ${esc(sup.via)}">arrived with ${esc(sup.relName)}'s ${sup.score >= CONFIRMED_SCORE ? "confirmed" : "likely"} match</span>`);
  }
  return chips.join("");
}

function truthOf(rid) { return data.truth[rid]; }
const firstName = (r) => r.name || (r.last ? `this ${r.last}` : "this person");

function renderResults() {
  const list = ranking(current.rid, 5);
  if (!list.length) { $("results").innerHTML = `<li class="empty">No shelter record fits this description, sex and age. Try fewer details or a different place.</li>`; $("graph-confirm").innerHTML = ""; return; }
  const who = current.rid.startsWith("Q") ? "the person" : firstName(current.report);
  $("results").innerHTML = list.map((c, i) => {
    const s = shelterById.get(c.sid);
    const isTrue = showKey && truthOf(current.rid) === c.sid;
    return `<li class="card ${c.confirmed ? "confirmed" : ""}" data-sid="${c.sid}">
      <span class="rank" aria-label="Rank ${i + 1}">${i + 1}</span>
      <h4>${esc(fullName(s))}<span class="id">${c.sid}</span></h4>
      <div class="meta">${esc(sitesName[s.site] || "Shelter " + s.site)} · ${sexWord(s.sex)}, staff guess ${s.age} · found ${(c.metres / 1000).toFixed(1)} km from where ${esc(who)} was last seen</div>
      <p class="desc">${esc(s.description)}</p>
      <div class="why" aria-label="Why this match">${whyChips(c)}${isTrue ? `<span class="chip key">answer key: true match</span>` : ""}</div>
      <div class="actions">${c.confirmed ? `<span class="stamp">✓ Confirmed</span>` : `<button data-confirm="${c.sid}" class="btn ${i === 0 ? "primary" : ""}" aria-label="Confirm ${esc(fullName(s))} (${c.sid}) is ${esc(who)}">This is ${esc(who)}</button>`}</div>
    </li>`;
  }).join("");
  const top = list[0], s = shelterById.get(top.sid);
  $("graph-confirm").innerHTML = top.confirmed ? `<span class="stamp">✓ ${esc(fullName(s))} confirmed</span>`
    : `<button class="btn primary" data-confirm="${top.sid}" aria-label="Confirm the top match ${esc(fullName(s))} (${top.sid}) is ${esc(who)}">Confirm #1: ${esc(fullName(s))}</button>`;
}

function renderFamily(moved) {
  if (!current.family.length) {
    $("family").innerHTML = `<p class="empty">${current.rid.startsWith("Q") ? "A typed description has no family. Open a family report (left) to see relatives re-rank when you confirm someone." : "No relatives reported."}</p>`;
    return;
  }
  const changed = (rid) => { const now = ranking(rid, 3).map((c) => c.sid), was = (current.prev[rid] || []).slice(0, 3); return !!moved && now.join() !== was.join(); };
  const order = [...current.family].sort((a, b) => changed(b) - changed(a));
  $("family").innerHTML = order.map((rid) => {
    const r = reportsById.get(rid);
    const list = ranking(rid, 3);
    const prev = (moved && current.prev[rid]) || [];
    return `<div class="rel ${changed(rid) ? "moved" : ""}">
      <div class="rel-head"><h4>${esc(fullName(r))}</h4><span class="sub">${sexWord(r.sex)}, ${r.age} · ${rid}</span></div>
      <div class="sub">${esc(r.description)}</div>
      <ol aria-label="Best matches for ${esc(fullName(r))}">${list.map((c, i) => {
        const s = shelterById.get(c.sid);
        const was = prev.indexOf(c.sid);
        const mv = moved && was >= 0 && was !== i ? `<span class="move ${was > i ? "up" : "down"}">${was > i ? "▲" : "▼"} was #${was + 1}</span>` : moved && was < 0 ? `<span class="move up">▲ new</span>` : "";
        const key = showKey && truthOf(rid) === c.sid ? ` <span class="chip key">answer key</span>` : "";
        return `<li data-sid="${c.sid}">${esc(fullName(s))} <span class="where">· ${esc(sitesName[s.site] || "")}</span>${c.confirmed ? " · <strong>confirmed</strong>" : ""}${mv}${key}</li>`;
      }).join("")}</ol>
      <button class="linkbtn" data-open="${rid}">Open ${esc(fullName(r))}'s report →</button></div>`;
  }).join("");
}

function confirm(sid) {
  const rid = current.rid;
  const prevRanks = Object.fromEntries(current.family.map((x) => [x, ranking(x, 10).map((c) => c.sid)]));
  current.prev = Object.fromEntries(current.family.map((x) => [x, ranking(x, 10).map((c) => c.sid)]));
  run(Q.confirm, { rid, sid, confirmed_score: CONFIRMED_SCORE });
  run(Q.taken, { rid, sid });
  rerank(current.family);
  renderResults();
  renderFamily(true);
  drawMap();
  showGraph("confirm", { sid, prevRanks });
  status(`Confirmed ${fullName(shelterById.get(sid))}. Relatives re-ranked through the graph.`);
}

function drawMap() {
  const k = 400 / extent, X = (x) => (x * k).toFixed(1), Y = (y) => (400 - y * k).toFixed(1);
  let s = `<path d="M0,${Y(extent * 0.55)} C120,${Y(extent * 0.45)} 260,${Y(extent * 0.7)} 400,${Y(extent * 0.6)}" stroke="#a9c9e4" stroke-width="10" fill="none"/>`;
  for (const l of data.landmarks) { const r = +X(l.x) > 300; s += `<rect x="${X(l.x) - 3}" y="${Y(l.y) - 3}" width="6" height="6" fill="#7b8590"/><text x="${r ? +X(l.x) - 6 : +X(l.x) + 6}" y="${+Y(l.y) + 4}" font-size="11" fill="#3d4650" text-anchor="${r ? "end" : "start"}">${esc(l.name)}</text>`; }
  data.sites.forEach(([x, y]) => { s += `<path d="M${+X(x) - 6},${+Y(y) + 5} l6,-10 l6,10 z" fill="#0f7a52"/>`; });
  if (current) {
    const r = current.report;
    ranking(current.rid, 5).forEach((c, i) => { const sh = shelterById.get(c.sid); s += `<circle cx="${X(sh.x)}" cy="${Y(sh.y)}" r="9" fill="${c.confirmed ? "#0f7a52" : "#f59e0b"}" stroke="#fff" stroke-width="1.5"/><text x="${X(sh.x)}" y="${+Y(sh.y) + 4}" font-size="11" font-weight="700" text-anchor="middle" fill="#fff">${i + 1}</text>`; });
    s += `<circle cx="${X(r.x)}" cy="${Y(r.y)}" r="7" fill="#b42318" stroke="#fff" stroke-width="2"/>`;
  } else if (lastSeen) {
    s += `<circle cx="${X(lastSeen.x)}" cy="${Y(lastSeen.y)}" r="7" fill="#b42318" stroke="#fff" stroke-width="2"/>`;
  }
  $("map").innerHTML = s;
}

// Accessible tabs: click, arrow keys, Home/End.
function tabs(list, onSelect) {
  const ts = [...list.querySelectorAll("[role=tab]")];
  const select = (t, focus) => {
    ts.forEach((x) => { const on = x === t; x.setAttribute("aria-selected", on); x.tabIndex = on ? 0 : -1; $(x.getAttribute("aria-controls")).hidden = !on; });
    if (focus) t.focus();
    onSelect && onSelect(t.id);
  };
  ts.forEach((t, i) => {
    t.addEventListener("click", () => select(t));
    t.addEventListener("keydown", (e) => {
      const j = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: ts.length - 1 }[e.key];
      if (j === undefined) return;
      e.preventDefault(); select(ts[(j + ts.length) % ts.length], true);
    });
  });
  return (id) => select($(id));
}
let setSearchTab, setResultTab;
let graphSeenFor = null;
function setView(v) {
  setResultTab(v === "graph" ? "tab-graph" : "tab-matches");
}

function wire() {
  setSearchTab = tabs(document.querySelector(".seg"));
  setResultTab = tabs(document.querySelector(".tabs2"), (id) => {
    if (id === "tab-graph" && graph && current && graphSeenFor !== current.rid + ":" + (current.confirmedAt || "")) { graph.replay(); }
    if (id === "tab-graph" && current) graphSeenFor = current.rid + ":" + (current.confirmedAt || "");
  });
  $("free-form").addEventListener("submit", freeSearch);
  $("report-filter").addEventListener("input", (e) => renderReportList(e.target.value));
  $("report-list").addEventListener("click", (e) => { const b = e.target.closest("button[data-rid]"); if (b) openReport(b.dataset.rid); });
  document.addEventListener("click", (e) => {
    const c = e.target.closest("button[data-confirm]"); if (c) { if (current) current.confirmedAt = Date.now(); graphSeenFor = current.rid + ":" + current.confirmedAt; confirm(c.dataset.confirm); return; }
    const o = e.target.closest("button[data-open]"); if (o) openReport(o.dataset.open, $("tab-graph").getAttribute("aria-selected") === "true" ? "graph" : "matches");
  });
  $("demo-btn").addEventListener("click", () => {
    if (!data.featured) return;
    setSearchTab("tab-reports");
    graphSeenFor = data.featured.first_rid + ":";
    openReport(data.featured.first_rid, "graph");
    $("workspace").focus({ preventScroll: true });
  });
  document.querySelectorAll(".ex").forEach((b) => b.addEventListener("click", () => { $("desc").value = b.dataset.ex; lastSeen = null; guessSexAge(); $("desc").focus(); }));
  $("map").addEventListener("click", (e) => {
    const pt = $("map").getBoundingClientRect();
    const x = ((e.clientX - pt.left) / pt.width) * extent, y = (1 - (e.clientY - pt.top) / pt.height) * extent;
    lastSeen = { x, y, label: `the point you clicked on the map (${(x / 1000).toFixed(1)} km east, ${(y / 1000).toFixed(1)} km north)` };
    $("place-hint").textContent = `Last seen: ${lastSeen.label}.`;
    if (!current) drawMap();
  });
  $("desc").addEventListener("input", guessSexAge);
  $("key").addEventListener("change", (e) => { showKey = e.target.checked; if (current) { renderResults(); renderFamily(); showGraph("static"); } });
  $("graph-replay").addEventListener("click", () => graph && graph.replay());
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
