// Shelter Desk browser app. Everything runs in this tab: Relate (WebAssembly), the text embedder,
// and the same Cypher files the Python benchmark uses (queries/*.cypher).
import init, { RelateDb } from "./vendor/relate-wasm/relate.js";
import { createEmbedder, DIM } from "./embedder.js";
import { createGraphView } from "./graphview.js";

// Where the shared files (queries/, shelterdesk/assets/, data/) live, relative to this script.
// "../" in the repo; a flat build (tools/build_static.py) sets <meta name="data-root" content="./">.
const ROOT = new URL(document.querySelector('meta[name="data-root"]')?.content || "../", import.meta.url);
const $ = (id) => document.getElementById(id);
const STOP = new Set("a an and the of in on with at to is are was were has have had wearing wears about approximately around very his her found near last seen".split(" "));
const W = 0.25, ROUNDS = 1, MIN_SUPPORT = 0.8, CONFIRMED_SCORE = 2.0;
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;

let db, emb, data, Q = {}, extent = 20000;
let current = null;          // { rid, report, family, prev, shown, confirmedSid, changed }
let lastSeen = null;         // { x, y, label } for a typed description
let graphFor = null, freeCount = 0, showKey = false, graph = null, view = "matches", graphSeen = null;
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
const shortName = (p) => p.name ? `${p.name} ${p.last || ""}`.trim() : p.last ? `${p.last} (no first name)` : "Name unknown";
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const person = (sex, age) => (age < 13 ? (sex === "f" ? "girl" : sex === "m" ? "boy" : "child") : sex === "f" ? "woman" : sex === "m" ? "man" : "person");
const pts = (x) => Math.round(x * 100);

const ICON = {
  link: "M10 14a4 4 0 0 0 6 .5l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-6-.5l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  pin: "M12 21s7-6.2 7-11.5a7 7 0 1 0-14 0C5 14.8 12 21 12 21z",
  meaning: "M4 7h16M4 12h16M4 17h10",
  words: "M7 7H4v6h4l-2 4M18 7h-3v6h4l-2 4",
  spelling: "M4 19l5-14 5 14M6 14h6M16 11h5M16 16h5",
  check: "M4 12.5l5 5L20 6.5",
};
const icon = (k, size = 16, sw = 2) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"><path d="${ICON[k]}"/>${k === "pin" ? '<circle cx="12" cy="9.5" r="2.5"/>' : ""}</svg>`;

let ready = false, pending = null, embReady = null;
const loadEmbedder = () => createEmbedder(async (n, kind) => {
  const r = await fetch(new URL("shelterdesk/assets/" + n, ROOT));
  return kind === "bin" ? r.arrayBuffer() : r.text();
});
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));

// Clicks before the graph is built are remembered and run as soon as it is ready,
// so the page is usable from the first paint instead of after loading.
function earlyClicks() {
  const btn = $("demo-btn");
  btn.disabled = false;
  btn.addEventListener("click", (e) => {
    if (ready) return;
    e.stopImmediatePropagation(); pending = "demo";
    btn.classList.add("loading"); btn.setAttribute("aria-busy", "true");
    btn.firstChild.textContent = "Opening the demo… ";
  });
  $("free-form").addEventListener("submit", (e) => {
    if (ready) return;
    e.preventDefault(); e.stopImmediatePropagation(); pending = "free";
    $("status-text").textContent = "Searching as soon as Relate is ready…";
  });
}

// The text embedder is only needed for typed searches; it loads after the graph is ready.
// Once it is in, everything works with the network off ("Runs offline").
function loadText() {
  embReady ??= (emb ? Promise.resolve(emb) : loadEmbedder()).then((e) => {
    emb = e;
    $("status-text").innerHTML = `<span class="wide-only">Runs offline in this browser</span><span class="phone-only">Offline</span>`;
    $("status").dataset.offline = "1";
    return e;
  }).catch((err) => {
    embReady = null;
    $("status-text").textContent = "Ready · typed search needs the network once more";
    throw err;
  });
  return embReady;
}

async function boot() {
  const t0 = performance.now();
  const status = (t) => { $("status-text").textContent = t; };
  earlyClicks();
  status("Starting Relate…");
  // Start every download at once. The 9 MB text embedder is not on this path: the demo records'
  // vectors are precomputed (data/demo_vectors.bin, tools/build_vectors.mjs), and the embedder
  // loads in the background for typed searches.
  const get = (p) => fetch(new URL(p, ROOT));
  const names = ["schema", "candidates_named", "candidates_noname", "propagate", "confirm", "taken", "relatives", "explain", "place_lookup"];
  const pWasm = init({ module_or_path: new URL("./vendor/relate-wasm/relate_bg.wasm", import.meta.url) });
  const pQ = Promise.all(names.map(async (n) => [n, await (await get(`queries/${n}.cypher`)).text()]));
  const pData = get("data/demo.json").then((r) => r.json());
  const pVec = get("data/demo_vectors.bin").then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null);
  await pWasm;
  db = new RelateDb();
  Q = Object.fromEntries(await pQ);
  status("Loading invented registers…");
  data = await pData;
  const vbuf = await pVec, nsh = data.shelter.length, nrec = nsh + data.reports.length;
  const vec = vbuf && vbuf.byteLength === nrec * DIM * 4 ? new Float32Array(vbuf) : null;
  if (!vec) emb = await loadEmbedder();   // no precomputed vectors: embed here (slower start, same results)
  const vecAt = (i, text) => (vec ? Array.from(vec.subarray(i * DIM, (i + 1) * DIM)) : emb.embed(text));
  extent = data.extent_m;
  data.site_names.forEach((n, i) => (sitesName[i] = n));
  status("Building the graph…");
  await nextFrame();
  for (const s of Q.schema.split(";")) if (s.trim()) run(s);
  run("CREATE FULLTEXT INDEX place_name IF NOT EXISTS FOR (p:Place) ON EACH [p.name]");
  run("UNWIND $rows AS r CREATE (:Place {name: r.name, loc: point({x: r.x, y: r.y})})", { rows: data.landmarks });
  const sh = data.shelter.map((s, i) => ({ ...s, name: s.name || "", last: s.last || "", emb: vecAt(i, s.description) }));
  sh.forEach((s) => shelterById.set(s.sid, s));
  for (let i = 0; i < sh.length; i += 500) {
    run(`UNWIND $rows AS r CREATE (:Shelter {sid: r.sid, name: r.name, last: r.last, description: r.description,
      loc: point({x: r.x, y: r.y}), site: r.site, sex: r.sex, age: r.age, embedding: vector(r.emb, 256, FLOAT32)})`, { rows: sh.slice(i, i + 500) });
    await nextFrame();
  }
  const rp = data.reports.map((r, i) => ({ ...r, name: r.name || "", last: r.last || "", emb: vecAt(nsh + i, r.description) }));
  rp.forEach((r) => reportsById.set(r.rid, r));
  for (let i = 0; i < rp.length; i += 500) {
    run(`UNWIND $rows AS r CREATE (:Report {rid: r.rid, name: r.name, last: r.last, description: r.description,
      loc: point({x: r.x, y: r.y}), sex: r.sex, age: r.age, embedding: vector(r.emb, 256, FLOAT32)})`, { rows: rp.slice(i, i + 500) });
    await nextFrame();
  }
  run("UNWIND $e AS e MATCH (a:Shelter {sid: e[0]}), (b:Shelter {sid: e[1]}) CREATE (a)-[:COMPANION]->(b)", { e: data.companions_shelter });
  run("UNWIND $e AS e MATCH (a:Report {rid: e[0]}), (b:Report {rid: e[1]}) CREATE (a)-[:RELATIVE]->(b)", { e: data.relatives_reports });
  const ms = Math.round(performance.now() - t0);
  status("Ready · loading text search…");
  $("status").dataset.ready = "1";
  $("status").title = `Relate in WebAssembly · ${rp.length} family reports, ${sh.length} shelter records · loaded in ${(ms / 1000).toFixed(1)} s · nothing leaves this computer`;
  renderWelcome();
  renderReportList("");
  renderLandmarks();
  drawMap();
  wire();
  ready = true;
  loadText();
  const btn = $("demo-btn");
  if (btn.classList.contains("loading")) { btn.classList.remove("loading"); btn.removeAttribute("aria-busy"); btn.firstChild.textContent = "Try the demo family "; }
  if (pending === "demo") btn.click();
  else if (pending === "free") $("free-form").requestSubmit();
  pending = null;
}

// ---------- matching (same queries as the Python benchmark) ----------
function candidates(report) {
  const named = !!report.name;
  let q = named ? Q.candidates_named : Q.candidates_noname;
  const p = { v: report.emb, desc_q: descQuery(report.description), x: report.x, y: report.y, radius: 6000.0, k: 40, top: 15,
    sex: report.sex, age: report.age ?? 40, age_tol: report.age == null ? 200 : ageTolerance(report.age) };
  // Typed search with "Not sure" for sex: the same query without the sex filter.
  if (!report.sex) { q = q.replace(/ WHERE s\.sex = \$sex(?= LIMIT)/g, "").replace(/s\.sex = \$sex AND /g, ""); delete p.sex; }
  if (named) p.name_q = nameQuery(report.name, report.last) || "zzzz";
  return { rows: run(q, p), query: q, params: p };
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
const truthOf = (rid) => data.truth[rid];

// The list on screen. Before a confirm it is the live ranking; after a confirm it is the list the
// desk confirmed from (the other records now score 0 in Relate and are shown as set aside).
function shownList() {
  if (current.confirmedSid) return current.shown.map((c) => ({ ...c, confirmed: c.sid === current.confirmedSid }));
  return ranking(current.rid, 5);
}

// ---------- graph view model: every number comes from a Relate query ----------
function recordMeta(s) { return s.age < 2 ? "baby, under 2" : `${person(s.sex, s.age)}, ${s.age < 13 ? "about " : "~"}${s.age}`; }
function graphModel() {
  const r = current.report;
  const cands = shownList().map((c) => ({
    sid: c.sid, name: shortName(shelterById.get(c.sid)), base: c.base, score: c.confirmed ? CONFIRMED_SCORE : c.score, confirmed: c.confirmed,
    why: parseWhy(c.why), isTrue: showKey && truthOf(current.rid) === c.sid, support: c.confirmed ? [] : supportFor(current.rid, c.sid),
  }));
  const relatives = current.family.slice(0, 4).map((rid) => {
    const rr = reportsById.get(rid);
    return { rid, first: rr.name || shortName(rr), name: fullName(rr), sub: `${rr.age} · ${person(rr.sex, rr.age)}`,
      cands: ranking(rid, 10).map((c) => { const s = shelterById.get(c.sid); return { sid: c.sid, name: shortName(s), meta: recordMeta(s), base: c.base, score: c.score,
        confirmed: c.confirmed, isTrue: showKey && truthOf(rid) === c.sid }; }) };
  });
  const m = cands.map((c) => c.sid), rs = [...new Set(relatives.flatMap((x) => x.cands.map((c) => c.sid)))];
  const pairs = m.length && rs.length ? run(`MATCH (a:Shelter)-[:COMPANION]-(b:Shelter) WHERE a.sid IN $m AND b.sid IN $r
      RETURN DISTINCT a.sid AS a, b.sid AS b`, { m, r: rs }) : [];
  const companions = [];
  for (const p of pairs) for (const x of relatives) if (x.cands.some((c) => c.sid === p.b)) companions.push([p.a, x.rid, p.b]);
  return {
    report: { name: current.rid.startsWith("Q") ? (r.name ? fullName(r) : "Your description") : fullName(r), rid: current.rid.startsWith("Q") ? "typed search" : r.rid,
      sub: `${r.age ?? "age ?"} · ${person(r.sex, r.age ?? 30)}`, place: r.near || "", named: !!r.name },
    cands, relatives, companions, w: W, minSupport: MIN_SUPPORT, confirmedSid: current.confirmedSid || null,
  };
}
function showGraph(mode, extra) {
  if (!graph) graph = createGraphView($("graph"), $("graph-caption"), $("graph-confirm"));
  const model = graphModel();
  graphFor = current.rid;
  if (mode === "confirm") graph.playConfirm(model, extra.sid, extra.prevRanks);
  else if (mode === "static") graph.showStatic(model);
  else graph.playSearch(model);
}

// ---------- screens ----------
function screen(name) {
  for (const s of ["welcome", "search", "person"]) $(s).hidden = s !== name;
  $("nav-search").setAttribute("aria-current", name === "search" ? "page" : "false");
  $("crumb").textContent = name === "person" && current ? personTitle() : "";
  $("sheet").hidden = true;
  window.scrollTo(0, 0);
}
const isTyped = () => current && current.rid.startsWith("Q");
const personTitle = () => (isTyped() ? (current.report.name ? fullName(current.report) : "Your description") : fullName(current.report));
const who = () => (isTyped() || !current.report.name ? "the person" : current.report.name);

function renderWelcome() {
  const f = data.featured && reportsById.get(data.featured.first_rid);
  if (!f) return;
  const s = shelterById.get(truthOf(f.rid));
  $("pair-family").innerHTML = `<p class="eyebrow">The family reported</p><p class="pair-name">${esc(fullName(f))}, ${f.age} <span class="id">${f.rid}</span></p><p class="pair-quote">“${esc(f.description)}${f.near ? `, last seen near the ${esc(f.near.toLowerCase())}` : ""}”</p>`;
  $("pair-shelter").innerHTML = `<p class="eyebrow">A shelter registered</p><p class="pair-name">${esc(shortName(s))} <span class="id">${s.sid}</span></p><p class="pair-quote">“${esc(s.description)}”</p>`;
  $("demo-hint").textContent = `Opens ${fullName(f)}’s family report: ${f.age}, last seen near the ${f.near ? f.near.toLowerCase() : "town centre"}.`;
}

function renderReportList(filter) {
  const f = filter.trim().toLowerCase();
  let items = data.reports.filter((r) => !f || r.rid.toLowerCase() === f || fullName(r).toLowerCase().includes(f) || r.description.toLowerCase().includes(f) || (r.near || "").toLowerCase().includes(f));
  if (!f && data.featured) items = [reportsById.get(data.featured.first_rid), ...items.filter((r) => r.rid !== data.featured.first_rid)];
  items = items.slice(0, 60);
  $("report-list").innerHTML = items.length ? items.map((r) => `<li><button class="report-item" data-rid="${r.rid}" ${current && current.rid === r.rid ? 'aria-current="true"' : ""}>
      <span class="ri-top"><span class="ri-name">${esc(fullName(r))}</span> <span class="ri-meta">${r.age} · ${person(r.sex, r.age)}</span>${data.featured && r.rid === data.featured.first_rid ? ' <span class="tag-demo">demo family</span>' : ""}</span>
      <span class="ri-place">${icon("pin", 15)} ${r.near ? `Last seen near ${esc(r.near)}` : "Last-seen place not given"}</span>
      <span class="id">${r.rid}</span></button></li>`).join("")
    : `<li class="empty-note">No report matches “${esc(filter)}”. Try a family name, a place, or a report number such as R663.</li>`;
}

function renderLandmarks() {
  $("landmark").innerHTML = `<option value="">Choose…</option>` + data.landmarks.map((l, i) => `<option value="${i}">${esc(l.name)}</option>`).join("");
}

function renderPerson() {
  const r = current.report, typed = isTyped();
  $("person-kind").innerHTML = typed ? "Your description" : `Missing person · <span class="id">${r.rid}</span>`;
  $("person-name").textContent = personTitle();
  $("person-facts").textContent = `${r.age ?? "age not given"} · ${person(r.sex, r.age ?? 30)}`;
  $("person-place").innerHTML = r.near ? `${icon("pin", 17, 2.4)} Last seen near ${esc(r.near)}` : "";
  $("person-quote").textContent = `“${r.description}”`;
  renderKin();
}
function renderKin() {
  if (!current.family.length) {
    $("person-kin").innerHTML = isTyped() ? `<p class="kin-note">A typed description has no family links. <button class="link" data-go="search">Open a family report</button> to see relatives re-rank.</p>` : "";
    return;
  }
  $("person-kin").innerHTML = `<p class="kin-label">Family also reported</p><div class="kin-chips">${current.family.map((rid) => {
    const x = reportsById.get(rid), ch = current.changed && current.changed.has(rid);
    return `<button class="kin-chip${ch ? " changed" : ""}" data-open="${rid}" aria-label="Open ${esc(fullName(x))}’s report${ch ? ", list changed" : ""}"><b>${esc(x.name || shortName(x))}</b> ${x.age}${ch ? ` · <span class="kin-up">▲ list changed</span>` : ""}</button>`;
  }).join("")}</div>`;
}

const CH_WORDS = { meaning: "description is similar", words: "uses the same words", spelling: "name is spelled alike", place: "found near where last seen" };
function whyChips(c) {
  const chips = parseWhy(c.why).sort((a, b) => a[1] - b[1]).map(([ch, rk]) => {
    const extra = ch === "place" && c.metres != null ? ` · ${c.metres < 1000 ? Math.round(c.metres / 10) * 10 + " m" : (c.metres / 1000).toFixed(1) + " km"}` : "";
    return `<li class="chip" title="${ch} search ranked it #${rk}">${icon(ch === "place" ? "pin" : ch)}${CH_WORDS[ch] || ch}${extra}</li>`;
  });
  if (!c.confirmed) for (const sup of supportFor(current.rid, c.sid).slice(0, 2)) {
    chips.push(`<li class="chip arrived" title="Arrived at the shelter together with ${esc(sup.via)}">${icon("link")}came in with ${esc(sup.relName)}’s ${sup.score >= CONFIRMED_SCORE ? "confirmed" : "likely"} match</li>`);
  }
  return chips.join("");
}

function scoreBlock(c, max) {
  return `<div class="score" title="Fused score. 100 = the best result from the four searches; each “arrived with” link adds up to 25 more.">
    <span class="score-n">${c.confirmed ? "Confirmed" : c.score >= 0.95 ? "Strong match" : c.score >= 0.6 ? "Possible" : "Weak"}</span>
    ${c.confirmed ? "" : `<span class="score-l">score ${pts(c.score)}</span>`}
    <span class="bar"><i style="--w:${c.confirmed ? 1 : Math.min(1, c.score / max).toFixed(3)}"></i></span></div>`;
}

// A plain-language guide: what this screen shows and what to press next.
function renderGuide() {
  const g = $("guide"); if (!current) { g.innerHTML = ""; return; }
  const w = who(), name = w === "the person" ? "the person" : w, list = shownList();
  const step = (n, of, title, body, actions = "") => `<p class="guide-step">Step ${n} of ${of}</p><div class="guide-main"><p class="guide-title">${title}</p><p>${body}</p></div>${actions ? `<div class="guide-actions">${actions}</div>` : ""}`;
  const of = current.family.length ? 3 : 2;
  if (view === "graph") {
    g.innerHTML = step(of, of, `How the app found ${esc(name)}`, `Read the picture left to right: ${isTyped() ? "your description" : "the family’s report"} → four kinds of search → shelter records${current.family.length ? " → the family. <b class=\"amber\">Orange lines</b> join people who arrived at a shelter together. That link is what moves a relative’s match up the list." : "."}`,
      `<button class="btn ghost" data-go="matches">← Back to the matches</button>`);
  } else if (!list.length) {
    g.innerHTML = step(1, of, "No match yet", "Nobody registered at a shelter looks close enough. Try fewer details or a different place.", `<button class="btn ghost" data-go="search">Change the description</button>`);
  } else if (!current.confirmedSid) {
    g.innerHTML = step(1, of, `Is one of these ${esc(name)}?`, `These people were registered at shelters. The best guess is at the top, with the reasons it matches. If it looks right, press <b>This is ${esc(name === "the person" ? "them" : name)}</b>.`);
  } else {
    const ch = [...(current.changed || [])];
    const moved = ch.map((x) => { const r = reportsById.get(x), t = ranking(x, 1)[0], was = (current.prev[x] || []).indexOf(t?.sid) + 1; return `<b>${esc(r.name || shortName(r))}</b>’s best match moved from ${was ? "#" + was : "outside the list"} to #1`; });
    g.innerHTML = step(2, of, `${esc(name === "the person" ? "Match" : name)} confirmed`,
      ch.length ? `That also helped the family: ${moved.join(", ")}, because they came into the shelter together. See the <b class="amber">orange box</b>${matchMedia("(max-width: 760px)").matches ? " under Family" : " on the right"}.`
        : current.family.length ? "The family’s lists did not change this time." : "This was a typed description, so there is no family to update.",
      `${current.family.length ? `<button class="btn primary" data-view-go="graph">Next: see how it was found →</button>` : ""}<button class="btn ghost" data-undo="1">Undo</button>`);
  }
}

function renderResults(justConfirmed) {
  const list = shownList();
  const n = list.length;
  $("tab-matches").innerHTML = `Matches <span class="count">· ${n}</span>`;
  if (!n) {
    $("results-h").textContent = "No matching records yet";
    $("results").innerHTML = `<li class="empty-card"><p class="empty-title">No matching records yet</p><p>Nothing registered so far is close to this description, sex and age. New arrivals may change that.</p><button class="link" data-go="search">Edit the description</button></li>`;
    $("graph-confirm").innerHTML = "";
    return;
  }
  $("results-h").textContent = n === 1 ? "1 matching shelter record" : `${n} best-matching shelter records`;
  const max = Math.max(1, ...list.map((c) => c.score));
  const conf = current.confirmedSid, w = who();
  $("results").innerHTML = list.map((c, i) => {
    const s = shelterById.get(c.sid), top = i === 0, isTrue = showKey && truthOf(current.rid) === c.sid;
    const act = c.confirmed
      ? `<span class="stamp${justConfirmed ? " land" : ""}">${icon("check", 20, 3)} Confirmed</span><button class="btn ghost" data-undo="${c.sid}">Undo</button>`
      : conf ? `<p class="set-aside">${esc(w === "the person" ? "This person" : w)} is confirmed as ${conf}. Undo that to choose this one.</p>`
      : `<button data-confirm="${c.sid}" class="btn ${top ? "primary big" : "secondary"}" aria-label="Confirm ${esc(shortName(s))} (${c.sid}) is ${esc(w)}">${top ? icon("check", 20, 3) : ""}This is ${esc(w === "the person" ? "them" : w)}</button>`;
    return `<li class="match${top ? " top" : ""}${c.confirmed ? " confirmed" : ""}${conf && !c.confirmed ? " aside" : ""}" data-sid="${c.sid}">
      <span class="m-rank" aria-label="Rank ${i + 1}">#${i + 1}</span>
      <div class="m-body">
        <h3 data-rank="#${i + 1} "><span class="m-name">${esc(shortName(s))}</span> <span class="m-meta">${esc(recordMeta(s))}</span> <span class="id">${c.sid}</span></h3>
        <p class="m-quote">“${esc(s.description)}”</p>
        <p class="m-where">${esc(sitesName[s.site] || "Shelter " + s.site)}</p>
        <ul class="chips" aria-label="Why this match">${whyChips(c)}${isTrue ? `<li class="chip key">answer key: true match</li>` : ""}</ul>
      </div>
      ${scoreBlock(c, max)}
      <div class="m-act">${act}</div>
    </li>`;
  }).join("");
  const t = list[0], ts = shelterById.get(t.sid);
  $("graph-confirm").innerHTML = conf ? `<span class="stamp small">${icon("check", 18, 3)} ${conf} confirmed</span>`
    : `<button class="btn primary wide" data-confirm="${t.sid}" aria-label="Confirm the top match ${esc(shortName(ts))} (${t.sid}) is ${esc(w)}">Confirm: ${t.sid} is ${esc(w === "the person" ? "them" : w)}</button>`;
}

function renderFamily(moved) {
  if (!current.family.length) {
    $("family-panel").hidden = isTyped();
    $("family").innerHTML = `<p class="empty-note">No relatives reported.</p>`;
    $("matches-view").classList.add("solo");
    return;
  }
  $("family-panel").hidden = false; $("matches-view").classList.remove("solo");
  const changed = current.changed || new Set();
  const order = [...current.family].sort((a, b) => changed.has(b) - changed.has(a));
  const ROW = 44;
  $("family").innerHTML = order.map((rid) => {
    const r = reportsById.get(rid), list = ranking(rid, 3), prev = (moved && current.prev[rid]) || null, ch = changed.has(rid);
    const head = list[0] && prev ? prev.indexOf(list[0].sid) + 1 : 0;
    const status = moved ? (ch ? `<span class="rel-status changed">List changed</span>` : `<span class="rel-status">Order unchanged</span>`) : "";
    const rows = list.length ? list.map((c, i) => {
      const s = shelterById.get(c.sid), was = prev ? prev.indexOf(c.sid) : i;
      let badge = "";
      if (prev) badge = was < 0 ? `<span class="rk new">New</span>` : was > i ? `<span class="rk up" aria-label="rose ${was - i}">▲ ${was - i}</span>` : was < i ? `<span class="rk down" aria-label="fell ${i - was}">▼ ${i - was}</span>` : `<span class="rk same">same</span>`;
      const rise = prev && ch && !REDUCED ? ` style="--from:${((was < 0 ? 3 : was) - i) * ROW}px"` : "";
      const key = showKey && truthOf(rid) === c.sid ? ` <span class="chip key">answer key</span>` : "";
      return `<li data-sid="${c.sid}" class="${prev && was > i && i === 0 ? "rose" : ""}${rise ? " rising" : ""}"${rise}><span class="f-rank">#${i + 1}</span><span class="f-name"><b>${esc(shortName(s))}</b> <span class="m-meta">${esc(recordMeta(s))}</span>${c.confirmed ? " · <b>confirmed</b>" : ""}${key}</span><span class="id">${c.sid}</span>${badge}</li>`;
    }).join("") : `<li class="none">No shelter records match yet.</li>`;
    let note = "";
    if (ch && current.confirmedSid && list[0]) {
      const linked = run(`MATCH (:Shelter {sid: $a})-[:COMPANION]-(b:Shelter {sid: $b}) RETURN count(*) AS n`, { a: current.confirmedSid, b: list[0].sid })[0].n > 0;
      const cs = shelterById.get(current.confirmedSid);
      if (linked) note = `<p class="rel-note">${icon("link")} Came into ${esc(sitesName[cs.site] || "the shelter")} together with ${esc(who() === "the person" ? "the confirmed person" : who())}</p>`;
    }
    const jump = ch && head !== 1 ? `<p class="jump" aria-hidden="true">${head ? `#${head}` : "new"} <span>→</span> <b>#1</b></p>` : "";
    return `<section class="rel${ch ? " changed" : ""}${ch && !REDUCED ? " glow" : ""}" aria-label="${esc(fullName(r))}${ch ? ", list changed" : ""}">
      <div class="rel-head"><h3><button class="link-plain" data-open="${rid}">${esc(fullName(r))}</button> <span class="m-meta">${r.age} · ${person(r.sex, r.age)}</span></h3>${status}</div>
      ${jump}<ol>${rows}</ol>${note}</section>`;
  }).join("");
}

function openReport(rid, v = "matches") {
  const fam = familyOf(rid);
  const res = buildFor([rid, ...fam]);
  const conf = run("MATCH (r:Report {rid: $rid})-[c:CANDIDATE {confirmed: true}]->(s) RETURN s.sid AS sid", { rid })[0];
  current = { rid, report: reportsById.get(rid), family: fam, changed: null, confirmedSid: conf ? conf.sid : null };
  current.prev = Object.fromEntries(fam.map((x) => [x, ranking(x, 10).map((c) => c.sid)]));
  current.shown = conf ? ranking(rid, 5) : null;
  afterOpen(res, v);
}
function afterOpen(res, v) {
  showQuery(res);
  renderPerson(); renderResults(); renderFamily(); drawMap();
  renderReportList($("report-filter").value);
  screen("person");
  graphSeen = null;
  setView(v);
  document.querySelector("#person h1").focus({ preventScroll: true });
  announce(`Showing ${shownList().length} matches for ${personTitle()}.`);
}

async function freeSearch(ev) {
  ev.preventDefault();
  if (!emb) {
    $("status-text").textContent = "Loading text search…";
    try { await loadText(); } catch { $("desc-error").hidden = false; $("desc-error").textContent = "Typed search needs one more download (the 9 MB text model). Reconnect and try again; family reports work now."; return; }
  }
  const text = $("desc").value.trim();
  if (!text) { $("desc").focus(); $("desc-error").textContent = "Type a description first: what they wore, their age, where they were last seen."; $("desc-error").hidden = false; return; }
  $("desc-error").hidden = true;
  let x, y, label;
  const place = run(Q.place_lookup, { q: descQuery(text) })[0];
  if (lastSeen) ({ x, y, label } = lastSeen);
  else if (place && place.sc > 0.5) { x = place.x; y = place.y; label = place.name; }
  else { x = extent / 2; y = extent / 2; label = ""; }
  const name = $("name").value.trim(), ageIn = $("age").value.trim();
  const rid = "Q" + ++freeCount;
  const r = { rid, name: name.split(" ")[0] || "", last: name.split(" ").slice(1).join(" "), description: text, x, y,
    sex: $("sex").value || null, age: ageIn === "" ? null : +ageIn, emb: emb.embed(text), near: label };
  reportsById.set(rid, r);
  run(`CREATE (:Report {rid: $rid, name: $name, last: $last, description: $description, loc: point({x: $x, y: $y}), sex: $sex, age: $age,
       embedding: vector($emb, 256, FLOAT32)})`, { ...r, sex: r.sex || "", age: r.age ?? -1 });
  const res = buildFor([rid]);
  current = { rid, report: r, family: [], prev: {}, changed: null, confirmedSid: null, shown: null };
  afterOpen(res, "matches");
}

function showQuery(res) {
  if (!res) { $("query-text").textContent = "This report’s match is already confirmed, so no search ran."; return; }
  const p = { ...res.params, v: `[${res.params.v.length} numbers]` };
  $("query-text").textContent = res.query + "\n\n// parameters\n" + JSON.stringify(p, null, 1);
}

function confirmMatch(sid) {
  const rid = current.rid;
  current.shown = ranking(rid, 5);
  const prevRanks = Object.fromEntries(current.family.map((x) => [x, ranking(x, 10).map((c) => c.sid)]));
  current.prev = prevRanks;
  run(Q.confirm, { rid, sid, confirmed_score: CONFIRMED_SCORE });
  run(Q.taken, { rid, sid });
  rerank(current.family);
  current.confirmedSid = sid;
  current.changed = new Set(current.family.filter((x) => ranking(x, 3).map((c) => c.sid).join() !== (prevRanks[x] || []).slice(0, 3).join()));
  renderResults(true); renderFamily(true); renderKin(); drawMap(); renderGuide();
  current.pendingConfirm = null;
  if (view === "graph") { showGraph("confirm", { sid, prevRanks }); graphSeen = key(); }
  else { graphSeen = null; current.pendingConfirm = { sid, prevRanks }; }
  const ch = [...current.changed];
  const msgs = ch.map((x) => { const r = reportsById.get(x), t = ranking(x, 1)[0], was = (prevRanks[x] || []).indexOf(t?.sid) + 1; return `${r.name || shortName(r)}’s list changed: ${t ? t.sid : "nothing"} ${was ? `moved from #${was}` : "is new"} to #1.`; });
  announce(`Confirmed ${sid} for ${personTitle()}. ${msgs.join(" ") || "No relative’s top three changed."}`);
  if (ch.length && matchMedia("(max-width: 760px)").matches && view !== "graph") showSheet(ch[0], prevRanks);
}

function undoConfirm() {
  const rid = current.rid;
  run("MATCH (r:Report {rid: $rid})-[c:CANDIDATE]->() DELETE c", { rid });
  current.confirmedSid = null; current.shown = null; current.changed = null; current.pendingConfirm = null;
  buildFor([rid, ...current.family]);
  current.prev = Object.fromEntries(current.family.map((x) => [x, ranking(x, 10).map((c) => c.sid)]));
  renderResults(); renderFamily(); renderKin(); drawMap(); renderGuide();
  if (view === "graph") showGraph("static");
  graphSeen = view === "graph" ? key() : null;
  announce("Confirmation undone. The matches are back to how the searches and the graph ranked them.");
}

function showSheet(rid, prevRanks) {
  const r = reportsById.get(rid), list = ranking(rid, 2), was = (prevRanks[rid] || []).indexOf(list[0]?.sid) + 1;
  $("sheet-body").innerHTML = `<h2 id="sheet-h">${esc(r.name || shortName(r))}’s list changed</h2>
    <div class="sheet-jump"><p class="jump">${was ? `#${was}` : "new"} <span>→</span> <b>#1</b></p><p>This record arrived together with ${esc(who() === "the person" ? "the confirmed person" : who() + "’s")}.</p></div>
    <ol>${list.map((c, i) => { const s = shelterById.get(c.sid), w = (prevRanks[rid] || []).indexOf(c.sid); return `<li class="${i === 0 ? "rose" : ""}"><span class="f-rank">#${i + 1}</span><span class="f-name"><b>${esc(shortName(s))}</b> <span class="m-meta">${esc(recordMeta(s))}</span></span><span class="id">${c.sid}</span>${w > i ? `<span class="rk up">▲ ${w - i}</span>` : w >= 0 && w < i ? `<span class="rk down">▼ ${i - w}</span>` : w < 0 ? `<span class="rk new">New</span>` : `<span class="rk same">same</span>`}</li>`; }).join("")}</ol>`;
  $("sheet").hidden = false;
  $("sheet-open").focus();
}

function announce(t) { $("live").textContent = ""; setTimeout(() => ($("live").textContent = t), 30); }

const MAP_W = 560, MAP_H = 220;
function drawMap() {
  // The invented town, stretched to fit the form. Landmark labels avoid each other.
  const X = (x) => +((x / extent) * MAP_W).toFixed(1), Y = (y) => +(MAP_H - (y / extent) * MAP_H).toFixed(1);
  let s = `<rect width="${MAP_W}" height="${MAP_H}" fill="#ebe4d3"/>`;
  s += `<path d="M0,${Y(extent * 0.12)} C170,${Y(extent * 0.24)} 360,${Y(extent * 0.04)} ${MAP_W},${Y(extent * 0.28)}" stroke="#b9cfdc" stroke-width="16" fill="none"/>`;
  for (const f of [0.25, 0.5, 0.75]) s += `<path d="M${MAP_W * f},0V${MAP_H}" stroke="#fffdf8" stroke-width="5"/><path d="M0,${MAP_H * f}H${MAP_W}" stroke="#fffdf8" stroke-width="5"/>`;
  const boxes = [];
  const free = (b) => b.x0 >= 2 && b.x1 <= MAP_W - 2 && b.y0 >= 2 && b.y1 <= MAP_H - 2 && boxes.every((o) => b.x1 < o.x0 || b.x0 > o.x1 || b.y1 < o.y0 || b.y0 > o.y1);
  for (const l of data.landmarks) {
    const x = X(l.x), y = Y(l.y), w = l.name.length * 6.2 + 4;
    const tries = [[x + 6, y + 4, "start"], [x - 6, y + 4, "end"], [x, y - 7, "middle"], [x, y + 15, "middle"]];
    let pick = tries[0];
    for (const t of tries) {
      const x0 = t[2] === "start" ? t[0] : t[2] === "end" ? t[0] - w : t[0] - w / 2;
      const b = { x0, x1: x0 + w, y0: t[1] - 10, y1: t[1] + 2 };
      if (free(b)) { pick = t; boxes.push(b); break; }
    }
    s += `<circle cx="${x}" cy="${y}" r="2.6" fill="#6d665a"/><text x="${pick[0]}" y="${pick[1]}" font-size="11" fill="#4D5663" text-anchor="${pick[2]}">${esc(l.name)}</text>`;
  }
  const pin = (x, y) => `<g transform="translate(${X(x) - 10},${Y(y) - 24}) scale(.85)"><path d="${ICON.pin}" fill="#fffdf8" stroke="#A8261B" stroke-width="3"/><circle cx="12" cy="9.5" r="2.8" fill="#A8261B"/></g>`;
  if (lastSeen) s += pin(lastSeen.x, lastSeen.y);
  $("map").innerHTML = s;
}
function setLastSeen(x, y, label) {
  lastSeen = { x, y, label };
  $("place-hint").textContent = `Last-seen point set: ${label}`;
  $("place-hint").hidden = false;
  drawMap();
}

// ---------- tabs: Matches · Family (phone only) · How it was found ----------
const key = () => current.rid + ":" + (current.confirmedSid || "");
function setView(v, focus) {
  const phone = matchMedia("(max-width: 760px)").matches;
  if (v === "family" && !phone) v = "matches";
  view = v;
  for (const [id, name] of [["tab-matches", "matches"], ["tab-family", "family"], ["tab-graph", "graph"]]) {
    const on = name === v; $(id).setAttribute("aria-selected", on); $(id).tabIndex = on ? 0 : -1;
    if (on && focus) $(id).focus();
  }
  $("matches-view").hidden = v === "graph";
  $("matches-view").dataset.focus = v;
  $("graph-panel").hidden = v !== "graph";
  renderGuide();
  if (v === "graph" && current && graphSeen !== key()) {
    graphSeen = key();
    if (current.pendingConfirm) { showGraph(graphFor === current.rid ? "confirm" : "static", current.pendingConfirm); current.pendingConfirm = null; } else showGraph("search");
  }
}

function wire() {
  const tabs = [...document.querySelectorAll("#view-tabs [role=tab]")];
  tabs.forEach((t) => {
    t.addEventListener("click", () => setView(t.dataset.view));
    t.addEventListener("keydown", (e) => {
      const vis = tabs.filter((x) => x.offsetParent !== null), i = vis.indexOf(t);
      const j = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: vis.length - 1 }[e.key];
      if (j === undefined) return;
      e.preventDefault(); setView(vis[(j + vis.length) % vis.length].dataset.view, true);
    });
  });
  $("free-form").addEventListener("submit", freeSearch);
  $("report-filter").addEventListener("input", (e) => renderReportList(e.target.value));
  $("report-list").addEventListener("click", (e) => { const b = e.target.closest("button[data-rid]"); if (b) openReport(b.dataset.rid); });
  document.addEventListener("click", (e) => {
    const c = e.target.closest("button[data-confirm]"); if (c) { confirmMatch(c.dataset.confirm); return; }
    const u = e.target.closest("button[data-undo]"); if (u) { undoConfirm(); return; }
    const o = e.target.closest("button[data-open]"); if (o) { openReport(o.dataset.open, view === "graph" ? "graph" : "matches"); return; }
    const vg = e.target.closest("[data-view-go]"); if (vg) { setView(vg.dataset.viewGo, true); window.scrollTo(0, 0); return; }
    const g = e.target.closest("[data-go]"); if (g) { e.preventDefault(); goto(g.dataset.go); }
  });
  $("demo-btn").addEventListener("click", () => { if (data.featured) openReport(data.featured.first_rid, "matches"); });
  document.querySelectorAll(".ex").forEach((b) => b.addEventListener("click", () => { $("desc").value = b.dataset.ex; guessSexAge(); $("desc").focus(); }));
  $("map").addEventListener("click", (e) => {
    const pt = $("map").getBoundingClientRect();
    const x = ((e.clientX - pt.left) / pt.width) * extent, y = (1 - (e.clientY - pt.top) / pt.height) * extent;
    const near = data.landmarks.map((l) => [Math.hypot(l.x - x, l.y - y), l]).sort((a, b) => a[0] - b[0])[0];
    $("landmark").value = "";
    setLastSeen(x, y, near && near[0] < 1500 ? `near ${near[1].name}` : `the point you clicked (${(x / 1000).toFixed(1)} km east, ${(y / 1000).toFixed(1)} km north)`);
  });
  $("landmark").addEventListener("change", (e) => {
    if (e.target.value === "") { lastSeen = null; $("place-hint").hidden = true; drawMap(); return; }
    const l = data.landmarks[+e.target.value]; setLastSeen(l.x, l.y, l.name);
  });
  $("desc").addEventListener("input", guessSexAge);
  $("key").addEventListener("change", (e) => { showKey = e.target.checked; if (current) { renderResults(); renderFamily(!!current.confirmedSid); if (view === "graph") showGraph("static"); } });
  $("graph-replay").addEventListener("click", () => { if (graph) graph.replay(); });
  $("sheet-open").addEventListener("click", () => { $("sheet").hidden = true; setView("family", true); });
  $("sheet-close").addEventListener("click", () => { $("sheet").hidden = true; });
  $("back").addEventListener("click", () => goto("search"));
  window.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("sheet").hidden) $("sheet").hidden = true; });
}
function goto(where) {
  if (where === "search") { screen("search"); $("report-filter").focus({ preventScroll: true }); }
  else if (where === "welcome") screen("welcome");
  else if (where === "matches") setView("matches", true);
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

boot().catch((e) => { $("status-text").textContent = "Error: " + e.message; $("status").dataset.ready = "error"; console.error(e); });
