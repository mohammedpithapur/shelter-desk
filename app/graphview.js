// "How it was found": draws how Relate found a person, from real query results and scores.
// Nothing here is invented: every node, link, rank and score comes from the model that app.js
// builds out of Relate query rows (candidates, CANDIDATE edges, COMPANION edges).
// Read left to right: the report, the four searches, the shelter records they found, the
// relatives' best matches, the relatives. Amber "arrived with" links carry evidence across the family.
// Plain SVG, re-drawn from state on each animation frame. No dependencies.

const REDUCED = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const CH = [
  { id: "meaning", label: "Meaning", sub: "vector index", icon: "M4 7h16M4 12h16M4 17h10" },
  { id: "words", label: "Words", sub: "full-text", icon: "M7 7H4v6h4l-2 4M18 7h-3v6h4l-2 4" },
  { id: "spelling", label: "Spelling", sub: "fuzzy name", icon: "M4 19l5-14 5 14M6 14h6M16 11h5M16 16h5" },
  { id: "place", label: "Place", sub: "distance", icon: "M12 21s7-6.2 7-11.5a7 7 0 1 0-14 0C5 14.8 12 21 12 21z" },
];
const CH_FOUND = { meaning: "meaning", words: "words", spelling: "spelling", place: "place" };
const VW = 1400;
const X = { report: 0, search: 250, rec: 520, best: 936, rel: 1250 };
const W = { report: 184, search: 196, rec: 292, best: 262, rel: 150 };
const H = { report: 150, search: 76, rec: 88, best: 74, rel: 64 };
const Y0 = 44, REC_STEP = 104, BEST_GAP = 10, GROUP_GAP = 24;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clip = (t, n) => { t = String(t ?? ""); return t.length > n ? t.slice(0, n - 1) + "…" : t; };
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const pts = (n) => Math.round(n * 100);

export function createGraphView(svg, caption, overlay) {
  let nodes = new Map(), edges = [], pulses = [], tweens = [], timers = [];
  let raf = 0, height = 600, lastModel = null, recBottom = 0;

  const now = () => performance.now();
  function tween(o, k, to, delay = 0, dur = 600) {
    if (REDUCED) { o[k] = to; kick(); return; }
    tweens.push({ o, k, from: null, to, t0: now() + delay, dur });
    kick();
  }
  function later(ms, fn) {
    if (REDUCED) return fn();
    const id = setTimeout(() => { timers = timers.filter((x) => x !== id); fn(); }, ms);
    timers.push(id);
  }
  function pulse(edge, delay = 0) { if (!REDUCED) { pulses.push({ edge, t0: now() + delay, dur: 1000 }); kick(); } }
  const say = (html) => { caption.innerHTML = html; };
  function kick() { if (!raf) raf = requestAnimationFrame(frame); }
  function frame() {
    raf = 0;
    const t = now();
    tweens = tweens.filter((tw) => {
      if (t < tw.t0) return true;
      if (tw.from === null) tw.from = tw.o[tw.k] ?? 0;
      const p = Math.min(1, (t - tw.t0) / tw.dur);
      tw.o[tw.k] = tw.from + (tw.to - tw.from) * ease(p);
      return p < 1;
    });
    pulses = pulses.filter((p) => t < p.t0 + p.dur);
    render(t);
    if (tweens.length || pulses.length) kick();
  }
  function stop() {
    timers.forEach(clearTimeout); timers = []; tweens = []; pulses = [];
    if (raf) cancelAnimationFrame(raf); raf = 0;
  }

  // ---------- scene ----------
  function node(id, props) {
    let n = nodes.get(id);
    if (!n) { n = { id, op: 0, bar: 0, ...props }; n.y = n.ty ?? 0; nodes.set(id, n); }
    else Object.assign(n, props);
    return n;
  }
  // Which relatives' records to show: each relative's #1, any record that arrived with one of
  // this person's records, and (after a confirm) the old #1. At most three per relative.
  function bestFor(model, r, prev) {
    const linked = new Set(model.companions.filter((c) => c[1] === r.rid).map((c) => c[2]));
    const keep = r.cands.filter((c, i) => i === 0 || linked.has(c.sid) || (prev && prev[0] === c.sid));
    return keep.slice(0, 3);
  }
  function layout(model, prevRanks) {
    const n = model.cands.length;
    recBottom = Y0 + Math.max(1, n) * REC_STEP - (REC_STEP - H.rec);
    const centre = Y0 + (recBottom - Y0) / 2;
    const want = new Set();
    // report
    const r = model.report;
    want.add(node("report", { kind: "report", x: X.report, w: W.report, h: H.report, ty: centre - H.report / 2, ...r }).id);
    // searches
    CH.forEach((c, i) => {
      const used = c.id !== "spelling" || r.named;
      want.add(node("s:" + c.id, { kind: "search", ch: c, used, x: X.search, w: W.search, h: H.search,
        ty: centre - (4 * H.search + 3 * 24) / 2 + i * (H.search + 24) }).id);
    });
    // records, in the given order (the caller sorts)
    model.cands.forEach((c, i) => {
      want.add(node("m:" + c.sid, { kind: "rec", c, x: X.rec, w: W.rec, h: H.rec, ty: Y0 + i * REC_STEP, top: i === 0 && !model.confirmedSid }).id);
    });
    // relatives
    let y = Y0;
    for (const rel of model.relatives) {
      const prev = prevRanks && prevRanks[rel.rid];
      const shown = bestFor(model, rel, prev);
      const gy = y;
      shown.forEach((c) => {
        const rank = rel.cands.indexOf(c) + 1;
        const was = prev ? prev.indexOf(c.sid) + 1 : 0;
        want.add(node(`b:${rel.rid}:${c.sid}`, { kind: "best", c, rank, was: prevRanks ? was : null, rid: rel.rid, x: X.best, w: W.best, h: H.best, ty: y }).id);
        y += H.best + BEST_GAP;
      });
      if (!shown.length) y += H.best + BEST_GAP;
      want.add(node("rel:" + rel.rid, { kind: "rel", rel, x: X.rel, w: W.rel, h: H.rel, ty: gy + (H.best - H.rel) / 2, first: shown[0] ? `b:${rel.rid}:${shown[0].sid}` : null }).id);
      y += GROUP_GAP - BEST_GAP;
    }
    height = Math.max(recBottom + 84, y + 10, Y0 + 4 * (H.search + 24) + 20);
    // links
    edges = [];
    const old = new Map();
    for (const c of CH) edges.push({ id: "rs:" + c.id, a: "report", b: "s:" + c.id, kind: "path" });
    for (const c of model.cands) for (const ch of new Set(c.why.map((w) => w[0]))) edges.push({ id: `sm:${ch}:${c.sid}`, a: "s:" + ch, b: "m:" + c.sid, kind: "path" });
    const linkSlots = new Map();
    for (const [m, rid, sid] of model.companions) {
      const b = `b:${rid}:${sid}`;
      if (!nodes.has(b) || !want.has(b) || !want.has("m:" + m)) continue;
      if (model.confirmedSid && m !== model.confirmedSid) continue;
      const rc = model.relatives.find((x) => x.rid === rid).cands.find((x) => x.sid === sid);
      const slot = linkSlots.get(m) ?? linkSlots.size; linkSlots.set(m, slot);
      edges.push({ id: `cp:${m}:${b}`, a: "m:" + m, b, kind: "arrived", slot, dim: !model.confirmedSid && rc.base < model.minSupport });
    }
    for (const rel of model.relatives) {
      const rn = nodes.get("rel:" + rel.rid);
      if (rn.first) edges.push({ id: "br:" + rel.rid, a: rn.first, b: rn.id, kind: "path" });
    }
    for (const e of edges) { const o = old.get(e.id); e.p = o ? o.p : 0; }
    for (const id of [...nodes.keys()]) if (!want.has(id)) nodes.delete(id);
    svg.setAttribute("viewBox", `0 0 ${VW} ${height}`);
    placeOverlay();
  }
  function placeOverlay() {
    if (!overlay) return;
    overlay.style.left = (X.rec / VW) * 100 + "%";
    overlay.style.width = (W.rec / VW) * 100 + "%";
    overlay.style.top = ((recBottom + 14) / height) * 100 + "%";
  }

  // ---------- geometry ----------
  function route(e) {
    const a = nodes.get(e.a), b = nodes.get(e.b);
    if (!a || !b) return null;
    const ay = a.y + a.h / 2, by = b.y + b.h / 2, ax = a.x + a.w, bx = b.x;
    let mx;
    if (e.kind === "arrived") mx = ax + 34 + e.slot * 20;
    else if (a.kind === "search") mx = bx - 18;
    else if (a.kind === "report") mx = ax + 30;
    else mx = (ax + bx) / 2;
    return [[ax, ay], [mx, ay], [mx, by], [bx, by]];
  }
  function along(p, t) {
    const seg = []; let L = 0;
    for (let i = 1; i < p.length; i++) { const l = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); seg.push(l); L += l; }
    let d = t * L;
    for (let i = 0; i < seg.length; i++) {
      if (d <= seg[i] || i === seg.length - 1) { const u = seg[i] ? d / seg[i] : 0; return [p[i][0] + (p[i + 1][0] - p[i][0]) * u, p[i][1] + (p[i + 1][1] - p[i][1]) * u]; }
      d -= seg[i];
    }
    return p[p.length - 1];
  }

  // ---------- drawing ----------
  function render(t) {
    let s = `<defs>
      <marker id="gv-ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,1 L9,5 L0,9 z" fill="#a39a8a"/></marker>
      <marker id="gv-am" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="4.2" markerHeight="4.2" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#B86E00"/></marker></defs>`;
    const titles = [[X.report, "1 · The report"], [X.search, "2 · Four searches"], [X.rec, "3 · Shelter records"], [X.best, "4 · Relatives’ best matches"], [X.rel, "5 · Relatives"]];
    s += titles.map(([x, l]) => `<text x="${x}" y="16" class="gv-col">${l}</text>`).join("");
    for (const e of edges) {
      const a = nodes.get(e.a), b = nodes.get(e.b), p = route(e);
      if (!p || e.p <= 0.001) continue;
      const op = Math.min(a.op, b.op) * (e.dim ? 0.3 : 1);
      if (op < 0.01) continue;
      const d = "M" + p.map((q) => q[0].toFixed(1) + "," + q[1].toFixed(1)).join(" L");
      const arrived = e.kind === "arrived";
      s += `<path d="${d}" pathLength="1" class="gv-e ${arrived ? "gv-arrived" : "gv-path"}" ${e.p > 0.98 ? `marker-end="url(#${arrived ? "gv-am" : "gv-ar"})"` : ""} style="stroke-dasharray:1 1;stroke-dashoffset:${(1 - e.p).toFixed(3)};opacity:${op.toFixed(3)}"/>`;
      if (arrived && !e.dim && e.p > 0.95) {
        const lx = p[0][0] + 10, ly = p[0][1] - 8, down = Math.abs(p[2][1] - p[1][1]) > 30;
        if (e.slot === 0 || !down) s += `<text x="${lx}" y="${ly}" class="gv-elabel" style="opacity:${op}">arrived with</text>`;
        else s += `<text x="${p[1][0] + 8}" y="${(p[1][1] + p[2][1]) / 2}" class="gv-elabel" style="opacity:${op}">arrived with</text>`;
      }
    }
    for (const n of nodes.values()) if (n.op > 0.01) s += drawNode(n);
    for (const q of pulses) {
      if (t < q.t0) continue;
      const p = route(q.edge); if (!p) continue;
      const [x, y] = along(p, ease(Math.min(1, (t - q.t0) / q.dur)));
      s += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="7" class="gv-pulse"/>`;
    }
    svg.innerHTML = s;
  }

  const bar = (x, y, w, v, cls = "") => `<rect x="${x}" y="${y}" width="${w}" height="7" rx="3.5" class="gv-bar-bg"/><rect x="${x}" y="${y}" width="${(w * Math.max(0, Math.min(1, v))).toFixed(1)}" height="7" rx="3.5" class="gv-bar ${cls}"/>`;
  const icon = (d, x, y, s = 17) => `<g transform="translate(${x},${y}) scale(${s / 24})"><path d="${d}" class="gv-icon"/></g>`;
  function drawNode(n) {
    const key = n.c?.isTrue || n.isTrue ? `<rect x="-5" y="-5" width="${n.w + 10}" height="${n.h + 10}" rx="10" class="gv-key"/>` : "";
    const g = (cls, inner) => `<g class="gv-n ${cls}" style="opacity:${n.op.toFixed(3)}" transform="translate(${n.x.toFixed(1)},${n.y.toFixed(1)})">${key}${inner}</g>`;
    if (n.kind === "report") return g("gv-report", `<rect width="${n.w}" height="${n.h}" rx="7" class="gv-box gv-strong"/>
      <text x="14" y="38" class="gv-t1">${esc(clip(n.name, 17))}</text>
      <text x="14" y="62" class="gv-t2">${esc(clip(n.sub, 24))}</text>
      ${n.place ? `${icon("M12 21s7-6.2 7-11.5a7 7 0 1 0-14 0C5 14.8 12 21 12 21z", 13, 70, 15)}<text x="32" y="83" class="gv-t2 gv-red">${esc(clip(n.place, 17))}</text>` : ""}
      <text x="14" y="${n.place ? 104 : 84}" class="gv-id">${esc(n.rid)}</text>`);
    if (n.kind === "search") return g("gv-search" + (n.used ? "" : " gv-unused"), `<rect width="${n.w}" height="${n.h}" rx="7" class="gv-box"/>
      ${icon(n.ch.icon, 13, 20)}<text x="38" y="35" class="gv-t3">${n.ch.label}</text>
      <text x="14" y="58" class="gv-t2">${n.used ? n.ch.sub : "not used: no name given"}</text>`);
    if (n.kind === "rec") {
      const c = n.c, conf = c.confirmed;
      const chs = [...new Set(c.why.map((w) => CH_FOUND[w[0]] || w[0]))];
      const found = chs.length === 4 ? "all four searches" : chs.join(" · ");
      return g(`gv-rec${n.top ? " gv-top" : ""}${conf ? " gv-confirmed" : ""}${n.glow ? " gv-glow" : ""}`, `<rect width="${n.w}" height="${n.h}" rx="7" class="gv-box"/>
        <text x="16" y="30" class="gv-t3">${esc(clip(c.name, 22))} <tspan class="gv-id">${esc(c.sid)}</tspan></text>
        <text x="${n.w - 14}" y="30" class="gv-score" text-anchor="end">${conf ? "✓" : pts(n.score ?? c.score)}</text>
        ${bar(14, 44, n.w - 28, conf ? 1 : n.bar, conf ? "gv-bar-ok" : "")}
        <text x="16" y="74" class="gv-t2">${conf ? "Confirmed by the desk" : esc(clip("found by " + (found || "the graph"), 38))}</text>`);
    }
    if (n.kind === "best") {
      const c = n.c, outside = n.rank > 3, moved = n.was !== null && n.was !== n.rank;
      const up = moved && (n.was === 0 || n.was > n.rank);
      const sub = moved ? (up ? (n.was ? `▲ ${n.was - n.rank} from #${n.was}` : "▲ new in the list") : `▼ ${n.rank - n.was} from #${n.was}`) + ` · ${c.sid}` : `${c.meta} · ${c.sid}`;
      return g(`gv-best${outside && !moved ? " gv-outside" : ""}${moved && up ? " gv-moved" : ""}${c.confirmed ? " gv-confirmed" : ""}`, `<rect width="${n.w}" height="${n.h}" rx="7" class="gv-box"/>
        <text x="14" y="32"><tspan class="gv-rank">#${n.rank}</tspan><tspan class="gv-t3" dx="8">${esc(clip(c.name, 18))}</tspan></text>
        <text x="14" y="57" class="gv-t2${moved && up ? " gv-amber" : ""}">${esc(clip(sub, 32))}</text>`);
    }
    if (n.kind === "rel") return g("gv-rel", `<rect width="${n.w}" height="${n.h}" rx="7" class="gv-box gv-strong"/>
      <text x="13" y="27" class="gv-t3">${esc(clip(n.rel.first, 13))}</text><text x="13" y="49" class="gv-t2">${esc(n.rel.sub)}</text>`);
    return "";
  }

  // ---------- stories ----------
  function moveAll(delay = 0, dur = 700) { for (const n of nodes.values()) if (n.ty !== undefined && Math.abs(n.y - n.ty) > 0.5) tween(n, "y", n.ty, delay, dur); }

  function playSearch(model) {
    stop(); nodes = new Map(); lastModel = model;
    // Show the records first in order of their base (search-only) score; the graph step reorders them.
    const byBase = { ...model, cands: [...model.cands].sort((a, b) => b.base - a.base || (a.sid < b.sid ? -1 : 1)) };
    layout(byBase);
    for (const n of nodes.values()) { n.y = n.ty; n.op = 0; n.bar = 0; if (n.kind === "rec") n.score = n.c.base; }
    const T = REDUCED ? () => 0 : (x) => x;
    tween(nodes.get("report"), "op", 1, 0, 400);
    say(`<b>1 · The report.</b> ${esc(model.report.name)}: ${esc(model.report.sub)}${model.report.place ? ", last seen near " + esc(model.report.place) : ""}.`);
    later(T(500), () => {
      CH.forEach((c, i) => tween(nodes.get("s:" + c.id), "op", 1, i * 110, 400));
      edges.filter((e) => e.a === "report").forEach((e, i) => tween(e, "p", 1, i * 110, 500));
      say(`<b>2 · Four searches, one Relate query.</b> Meaning (vector index), words (full-text)${model.report.named ? ", spelling (fuzzy name)" : ""} and place (distance from the last-seen point), each filtered by sex and estimated age.${model.report.named ? "" : " No name was given, so the spelling search is skipped."}`);
    });
    later(T(1500), () => {
      edges.filter((e) => e.id.startsWith("sm:")).forEach((e) => tween(e, "p", 1, 0, 700));
      [...nodes.values()].filter((n) => n.kind === "rec").forEach((n, i) => { tween(n, "op", 1, 200 + i * 120, 400); tween(n, "bar", n.c.base / maxScore(model), 300 + i * 120, 700); });
      const top = byBase.cands[0];
      say(top ? `<b>3 · Shelter records.</b> Each record’s ranks in the searches are fused into one score (reciprocal rank fusion, 100 = the best fused rank). Top so far: <b>${esc(top.name)}</b> (${esc(top.sid)}), ${pts(top.base)}.` : `<b>3 · Shelter records.</b> No record fits this sex and age.`);
    });
    if (!model.relatives.length) {
      later(T(2900), () => say(`<b>Result.</b> ${model.cands.length ? `${esc(model.cands[0].name)} (${esc(model.cands[0].sid)}) ranks first.` : "No match yet."} A typed description has no family, so there is no graph step. Open a family report to see it.`));
      return;
    }
    later(T(2900), () => {
      [...nodes.values()].filter((n) => n.kind === "best" || n.kind === "rel").forEach((n, i) => tween(n, "op", 1, i * 60, 400));
      edges.filter((e) => e.id.startsWith("br:")).forEach((e) => tween(e, "p", 1, 300, 500));
      say(`<b>4 · The family.</b> ${model.relatives.length} relative${model.relatives.length > 1 ? "s" : ""} from the same family report, and the shelter record each one best matches right now.`);
    });
    later(T(4300), () => {
      const arrived = edges.filter((e) => e.kind === "arrived");
      arrived.forEach((e, i) => { tween(e, "p", 1, i * 150, 700); if (!e.dim) pulse(e, 700 + i * 150); });
      say(supportCaption(model));
    });
    later(T(5900), () => {
      // Real scores after the graph step, and the real final order.
      layout(model);
      for (const n of nodes.values()) if (n.kind === "rec") {
        tween(n, "score", n.c.score, 0, 700); tween(n, "bar", n.c.score / maxScore(model), 0, 700);
        if (n.c.score - n.c.base > 1e-6) { n.glow = 1; later(1400, () => { n.glow = 0; kick(); }); }
      }
      edges.forEach((e) => (e.p = 1));
      moveAll(200, 800);
    });
  }
  const maxScore = (m) => Math.max(1, ...m.cands.map((c) => (c.confirmed ? 0 : c.score)));

  function supportCaption(model) {
    const lines = [];
    for (const c of model.cands) {
      const sup = c.support.filter((x) => x.score >= model.minSupport);
      if (!sup.length) continue;
      const parts = sup.map((x) => `${pts(model.w * x.score)} because it arrived with ${esc(x.via)}, ${esc(x.relName)}’s likely match`).join(" + ");
      lines.push(`<b>${esc(c.name)} (${esc(c.sid)})</b>: ${pts(c.base)} + ${parts} = <b>${pts(c.score)}</b>`);
      if (lines.length === 2) break;
    }
    const head = `<b>5 · Arrived together.</b> People who reached a shelter together are linked. A record gains ${model.w} × a relative’s match score when that match is strong (${pts(model.minSupport)} or more) and arrived with it.`;
    return head + (lines.length ? "<br>" + lines.join("<br>") : "<br>None of these records arrived with a relative’s strong match, so the order stays as the searches set it.");
  }

  function playConfirm(model, sid, prevRanks) {
    if (!lastModel) return showStatic(model);
    if (timers.length || tweens.length) showStatic(lastModel);
    stop(); lastModel = model;
    const keep = new Map([...nodes].map(([k, n]) => [k, { y: n.y, op: n.op }]));
    layout(model, prevRanks);
    for (const [k, n] of nodes) {
      const was = keep.get(k);
      if (was) { n.y = was.y; n.op = was.op; } else { n.y = n.ty; n.op = 0; }
      if (n.kind === "rec") { n.score = n.c.score; n.bar = n.c.confirmed ? 1 : 0; if (!n.c.confirmed) tween(n, "op", 0.35, 0, 400); }
    }
    const cn = model.cands.find((c) => c.sid === sid);
    say(`<b>Confirmed ${esc(cn?.name)} (${esc(sid)}).</b> The record is taken: its score becomes the maximum and it leaves every other list. Evidence now travels along its “arrived with” links.`);
    const hot = edges.filter((e) => e.kind === "arrived");
    hot.forEach((e, i) => { e.p = 0; tween(e, "p", 1, 200 + i * 120, 600); pulse(e, 450 + i * 150); });
    edges.filter((e) => e.kind !== "arrived").forEach((e) => (e.p = 1));
    later(REDUCED ? 0 : 1500, () => {
      for (const n of nodes.values()) if (n.kind !== "rec") tween(n, "op", 1, 0, 400);
      moveAll(0, 900);
      const lines = model.relatives.map((r) => {
        const c = r.cands[0], was = (prevRanks[r.rid] || []).indexOf(c?.sid) + 1;
        return c && was !== 1 ? `${esc(r.first)}: ${esc(c.name)} (${esc(c.sid)}) ${was ? `#${was} → #1` : "new → #1"}` : null;
      }).filter(Boolean);
      say(`<b>The family re-ranked.</b> Records that arrived with ${esc(sid)} gain ${model.w} × its score.` + (lines.length ? "<br>" + lines.join("<br>") : "<br>No relative’s top match changed."));
    });
  }

  function showStatic(model) {
    stop(); lastModel = model; layout(model);
    for (const n of nodes.values()) { n.y = n.ty; n.op = n.kind === "rec" && model.confirmedSid && !n.c.confirmed ? 0.35 : 1; if (n.kind === "rec") { n.score = n.c.score; n.bar = n.c.confirmed ? 1 : n.c.score / maxScore(model); } }
    edges.forEach((e) => (e.p = 1));
    render(now());
  }

  return { playSearch, playConfirm, showStatic, replay() { if (lastModel) (lastModel.confirmedSid ? showStatic : playSearch)(lastModel); } };
}
