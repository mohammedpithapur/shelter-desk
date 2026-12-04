// Graph view: draws how Relate found a person, from the real query results and scores.
// Nothing here is invented: every node, edge, rank and score comes from the model that
// app.js builds out of Relate query rows (candidates, CANDIDATE edges, COMPANION edges).
// Rendering is plain SVG, re-drawn from state on each animation frame. No dependencies.

const REDUCED = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const CH = [
  { id: "meaning", label: "meaning", sub: "vector index" },
  { id: "words", label: "words", sub: "full-text" },
  { id: "spelling", label: "spelling", sub: "fuzzy name" },
  { id: "place", label: "place", sub: "distance" },
];
const X = { report: 10, channel: 172, cand: 296, rcand: 664, rel: 858 };
const W = { report: 140, channel: 100, cand: 280, rcand: 176, rel: 136 };
const H = { report: 64, channel: 34, cand: 46, rcand: 32, rel: 44 };
const COL = { ink: "#1d2327", muted: "#5d6670", line: "#c9ced4", accent: "#0b6e4f", soft: "#e3f3ec", gold: "#d97706", pulse: "#f59e0b", key: "#7c3aed" };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clip = (t, n) => (t.length > n ? t.slice(0, n - 1) + "…" : t);
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

export function createGraphView(svg, caption) {
  const nodes = new Map();          // id -> node state
  let edges = [];                   // edge state
  let pulses = [];                  // moving dots along edges
  let tweens = [];                  // { o, k, from, to, t0, dur }
  let timers = [];
  let raf = 0, height = 320, lastModel = null, steps = [];

  const now = () => performance.now();
  function tween(o, k, to, delay = 0, dur = 600) {
    if (REDUCED) { o[k] = to; return; }
    tweens.push({ o, k, from: null, to, t0: now() + delay, dur });
    kick();
  }
  function later(ms, fn) {
    if (REDUCED) return fn();
    const id = setTimeout(() => { timers = timers.filter((x) => x !== id); fn(); }, ms);
    timers.push(id);
  }
  function pulse(edge, reverse, delay = 0, color = COL.pulse) {
    if (REDUCED) return;
    pulses.push({ edge, reverse, t0: now() + delay, dur: 900, color });
    kick();
  }
  function say(html) { caption.innerHTML = html; }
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

  // ---------- geometry ----------
  const right = (n) => [n.x + n.w, n.y + n.h / 2];
  const left = (n) => [n.x, n.y + n.h / 2];
  function bez(a, b, kind) {
    if (kind === "relative") {
      const [x1, y1] = [a.x + a.w / 2, a.y], [x2, y2] = [b.x + b.w / 2, b.y];
      const top = Math.min(y1, y2) - 34;
      return [x1, y1, x1, top, x2, top, x2, y2];
    }
    const [x1, y1] = right(a), [x2, y2] = left(b), m = (x2 - x1) / 2;
    return [x1, y1, x1 + m, y1, x2 - m, y2, x2, y2];
  }
  const at = (c, t) => {
    const u = 1 - t;
    return [u * u * u * c[0] + 3 * u * u * t * c[2] + 3 * u * t * t * c[4] + t * t * t * c[6],
            u * u * u * c[1] + 3 * u * u * t * c[3] + 3 * u * t * t * c[5] + t * t * t * c[7]];
  };

  // ---------- drawing ----------
  function render(t) {
    let s = `<defs><filter id="gv-glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>`;
    // column titles
    const titles = [[X.report, "Report"], [X.channel, "4 searches, 1 query"], [X.cand, "Shelter records (score)"], [X.rcand, "Relatives' best matches"], [X.rel, "Same family"]];
    s += titles.map(([x, l]) => `<text x="${x}" y="14" class="gv-col">${l}</text>`).join("");
    for (const e of edges) {
      const a = nodes.get(e.a), b = nodes.get(e.b);
      if (!a || !b || e.p <= 0.001) continue;
      const c = bez(a, b, e.kind);
      const d = `M${c[0]},${c[1]} C${c[2]},${c[3]} ${c[4]},${c[5]} ${c[6]},${c[7]}`;
      const op = Math.min(a.shown, b.shown) * (e.dim ? 0.35 : 1);
      if (e.kind === "relative") continue;   // the family is shown by the right-hand column instead of long arcs
      const cls = `gv-e gv-${e.kind}${e.hot ? " gv-hot" : ""}`;
      s += `<path d="${d}" pathLength="1" class="${cls}" style="stroke-width:${e.width || 1.5};stroke-dasharray:1 1;stroke-dashoffset:${(1 - e.p).toFixed(3)};opacity:${op.toFixed(3)}"/>`;
      if (e.label && e.hot && e.p > 0.95) {
        const [mx, my] = at(c, e.labelAt || 0.5);
        s += `<g style="opacity:${op}"><rect x="${mx - 34}" y="${my - 8}" width="68" height="15" rx="7" class="gv-chip"/><text x="${mx}" y="${my + 3}" class="gv-elabel" text-anchor="middle">${esc(e.label)}</text></g>`;
      }
    }
    for (const p of pulses) {
      if (t < p.t0) continue;
      const a = nodes.get(p.edge.a), b = nodes.get(p.edge.b);
      if (!a || !b) continue;
      let u = ease(Math.min(1, (t - p.t0) / p.dur)); if (p.reverse) u = 1 - u;
      const [x, y] = at(bez(a, b, p.edge.kind), u);
      s += `<circle cx="${x}" cy="${y}" r="5.5" fill="${p.color}" filter="url(#gv-glow)"/>`;
    }
    for (const n of nodes.values()) if (n.shown > 0.01) s += drawNode(n);
    svg.innerHTML = s;
  }

  function drawNode(n) {
    const o = n.shown.toFixed(3), lit = n.lit || 0;
    const g = (inner) => `<g class="gv-n gv-node-${n.kind}" style="opacity:${o}" transform="translate(${n.x.toFixed(1)},${n.y.toFixed(1)})">${inner}</g>`;
    const ring = n.isTrue ? `<rect x="-4" y="-4" width="${n.w + 8}" height="${n.h + 8}" rx="11" class="gv-key"/>` : "";
    if (n.kind === "channel") {
      return g(`<rect width="${n.w}" height="${n.h}" rx="17" class="gv-chan" style="fill:${lit > 0.5 ? COL.soft : "#fff"};stroke:${lit > 0.5 ? COL.accent : COL.line}"/>
        <text x="${n.w / 2}" y="14" text-anchor="middle" class="gv-t">${n.label}</text><text x="${n.w / 2}" y="27" text-anchor="middle" class="gv-s">${n.sub}</text>`);
    }
    if (n.kind === "report" || n.kind === "rel") {
      return g(`${ring}<rect width="${n.w}" height="${n.h}" rx="8" class="gv-rep${n.kind === "report" ? " gv-main" : ""}"/>
        <text x="10" y="17" class="gv-t">${esc(n.label)}</text><text x="10" y="32" class="gv-s">${esc(n.sub)}</text>${n.sub2 ? `<text x="10" y="47" class="gv-s">${esc(n.sub2)}</text>` : ""}`);
    }
    // candidate (main or relative's): score bar shows the live score (max 2.0 = confirmed)
    const frac = Math.max(0, Math.min(1, (n.score || 0) / 2));
    const conf = n.confirmed;
    const glow = n.glow > 0.02 ? `<rect x="-3" y="-3" width="${n.w + 6}" height="${n.h + 6}" rx="10" fill="none" stroke="${COL.pulse}" stroke-width="3" style="opacity:${n.glow.toFixed(2)}"/>` : "";
    const rank = n.rank ? `<text x="${n.w - 8}" y="14" text-anchor="end" class="gv-rank">#${n.rank}</text>` : "";
    const move = n.move ? `<text x="${n.w - 8}" y="${n.h - 9}" text-anchor="end" class="gv-move ${n.move.startsWith("▲") ? "up" : "down"}">${esc(n.move)}</text>` : "";
    const main = n.kind === "cand";
    const sc = n.score > 0.005 || conf ? n.score.toFixed(2) : "–";
    return g(`${ring}${glow}<rect width="${n.w}" height="${n.h}" rx="8" class="gv-cand${conf ? " gv-conf" : ""}"/>
      <rect x="0" y="${n.h - 5}" width="${(n.w * frac).toFixed(1)}" height="5" rx="2" class="gv-bar${conf ? " gv-conf" : ""}"/>
      <text x="9" y="15" class="gv-t">${esc(clip(n.label, main ? 34 : 21))}</text>
      ${main ? `<text x="9" y="31" class="gv-s">${esc(n.sub || "")}</text><text x="${n.w - 8}" y="33" text-anchor="end" class="gv-score">${conf ? "✓ " : ""}${sc}</text>`
             : `<text x="9" y="26" class="gv-s">${conf ? "confirmed" : "score"} ${sc}</text>`}
      ${rank}${move}`);
  }

  // ---------- model -> scene ----------
  function layout(model) {
    const cands = [...model.cands];
    const mainRows = Math.max(cands.length, 4);
    const rels = model.relatives.slice(0, 4);
    let relRows = 0; rels.forEach((r) => (relRows += Math.max(1, r.cands.length)));
    const relH = relRows * 40 + Math.max(0, rels.length - 1) * 16;
    const mainH = mainRows * 56;
    height = Math.max(mainH, relH, 250) + 70;
    svg.setAttribute("viewBox", `0 0 1000 ${height}`);
    const top = 30, mid = top + (height - top - 30) / 2;
    return { cands, rels, top, mid };
  }

  function ensure(id, init) {
    let n = nodes.get(id);
    if (!n) { n = { id, shown: 0, lit: 0, glow: 0, score: 0, ...init }; nodes.set(id, n); }
    else Object.assign(n, init, { x: init.x ?? n.x });
    return n;
  }

  // Place candidate nodes in score order (targets only; positions tween).
  function placeMain(cands, top, key = "score") {
    const order = [...cands].sort((a, b) => b[key] - a[key] || (a.sid < b.sid ? -1 : 1));
    const gap = 56, h0 = top + 10 + Math.max(0, (Math.max(order.length, 4) - order.length) * gap) / 2;
    order.forEach((c, i) => { const n = nodes.get("m:" + c.sid); n.rank = i + 1; n.ty = h0 + i * gap; });
  }
  function placeRel(rels, top) {
    let y = top + 10;
    const total = rels.reduce((a, r) => a + Math.max(1, r.cands.length) * 40, 0) + Math.max(0, rels.length - 1) * 16;
    y += Math.max(0, (height - 60 - total) / 2 - 10);
    for (const r of rels) {
      const rows = Math.max(1, r.cands.length);
      const rn = nodes.get("rel:" + r.rid);
      rn.ty = y + (rows * 40 - H.rel) / 2 - 4;
      r.cands.forEach((c, i) => { const n = nodes.get(`r:${r.rid}:${c.sid}`); n.ty = y + i * 40; n.rank = i + 1; });
      y += rows * 40 + 16;
    }
  }
  function moveToTargets(delay = 0, dur = 800) {
    for (const n of nodes.values()) if (n.ty !== undefined && Math.abs(n.ty - n.y) > 0.5) tween(n, "y", n.ty, delay, dur);
  }

  function buildScene(model) {
    stop(); nodes.clear(); edges = []; svg.innerHTML = "";
    const { cands, rels, top, mid } = layout(model);
    const rep = ensure("report", { kind: "report", x: X.report, w: W.report, h: H.report, y: mid - H.report / 2, label: model.report.label, sub: model.report.sub, sub2: model.report.sub2 });
    const chans = CH.filter((c) => c.id !== "spelling" || model.report.named);
    chans.forEach((c, i) => {
      ensure("ch:" + c.id, { kind: "channel", x: X.channel, w: W.channel, h: H.channel, y: mid - (chans.length * 46) / 2 + i * 46 + 6, label: c.label, sub: c.sub });
      edges.push({ id: "q:" + c.id, a: "report", b: "ch:" + c.id, kind: "query", p: 0 });
    });
    for (const c of cands) {
      const n = ensure("m:" + c.sid, { kind: "cand", x: X.cand, w: W.cand, h: H.cand, label: c.label, sub: c.why.map(([ch, r]) => ch + " #" + r).join("  "), score: 0, confirmed: c.confirmed, isTrue: c.isTrue });
      n.y = top + 10; n.data = c;
      for (const [ch, r] of c.why) if (nodes.has("ch:" + ch)) edges.push({ id: `c:${ch}:${c.sid}`, a: "ch:" + ch, b: "m:" + c.sid, kind: "channel", p: 0, width: 0.6 + 3.2 * (10 / (9 + r)), rank: r, ch });
    }
    placeMain(cands, top, "base");
    for (const n of nodes.values()) if (n.kind === "cand") n.y = n.ty;
    for (const r of rels) {
      ensure("rel:" + r.rid, { kind: "rel", x: X.rel, w: W.rel, h: H.rel, label: r.label, sub: r.sub, isTrue: false });
      edges.push({ id: "R:" + r.rid, a: "report", b: "rel:" + r.rid, kind: "relative", p: 0 });
      for (const c of r.cands) {
        ensure(`r:${r.rid}:${c.sid}`, { kind: "rcand", x: X.rcand, w: W.rcand, h: H.rcand, label: c.label, score: c.score, confirmed: c.confirmed, isTrue: c.isTrue });
        edges.push({ id: `rc:${r.rid}:${c.sid}`, a: `r:${r.rid}:${c.sid}`, b: "rel:" + r.rid, kind: "candidate", p: 0, dim: c.base < model.minSupport });
      }
    }
    placeRel(rels, top);
    for (const n of nodes.values()) if (n.kind === "rel" || n.kind === "rcand") n.y = n.ty;
    addCompanionEdges(model);
    rep.shown = 0;
  }

  function addCompanionEdges(model) {
    edges = edges.filter((e) => e.kind !== "companion");
    for (const [m, rid, r] of model.companions) {
      const rc = model.relatives.find((x) => x.rid === rid)?.cands.find((c) => c.sid === r);
      if (!rc || !nodes.has("m:" + m) || !nodes.has(`r:${rid}:${r}`)) continue;
      const strong = rc.base >= model.minSupport;   // the propagate query uses the relative's base score
      edges.push({ id: `cp:${m}:${rid}:${r}`, a: "m:" + m, b: `r:${rid}:${r}`, kind: "companion", p: 0, hot: strong, dim: !strong, label: "ARRIVED WITH", labelAt: 0.5, width: strong ? 2.6 : 1.2 });
    }
  }

  // ---------- stories ----------
  function playSearch(model) {
    lastModel = model;
    buildScene(model);
    const rep = nodes.get("report");
    const chans = CH.filter((c) => nodes.has("ch:" + c.id));
    const top = model.cands.slice().sort((a, b) => b.score - a.score)[0];
    steps = [];
    tween(rep, "shown", 1, 0, 400);
    say(`<b>1 · One Relate query, four searches.</b> Meaning (vector index), words (full-text)${model.report.named ? ", spelling (fuzzy name)" : ""} and place (distance from the last-seen point), each filtered by sex and estimated age.`);
    chans.forEach((c, i) => {
      const n = nodes.get("ch:" + c.id), d = 350 + i * 320;
      tween(n, "shown", 1, d, 300);
      later(d, () => { n.lit = 1; });
      const qe = edges.find((e) => e.id === "q:" + c.id); tween(qe, "p", 1, d - 150, 350);
      for (const e of edges.filter((e) => e.kind === "channel" && e.ch === c.id)) {
        tween(nodes.get(e.b), "shown", 1, d + 150, 400);
        tween(e, "p", 1, d + 150, 700);
      }
    });
    const t2 = 350 + chans.length * 320 + 600;
    later(t2, () => {
      for (const c of model.cands) tween(nodes.get("m:" + c.sid), "score", c.base, 0, 700);
      say(`<b>2 · Fused by rank.</b> Each record's ranks in the four searches become one base score (reciprocal rank fusion). Top: <b>${esc(top?.sid)}</b>, ${esc(nodes.get("m:" + top?.sid)?.sub || "")}.`);
    });
    if (!model.relatives.length) {
      later(t2 + 900, () => { placeMain(model.cands, 30, "score"); moveToTargets(0, 600); say(sayStage2NoFamily(model)); });
      return;
    }
    const t3 = t2 + 1500;
    later(t3, () => {
      say(`<b>3 · The graph.</b> Relatives from the same family report, and the shelter records they best match.`);
      for (const n of nodes.values()) if (n.kind === "rel" || n.kind === "rcand") tween(n, "shown", 1, 0, 500);
      for (const e of edges) if (e.kind === "relative" || e.kind === "candidate") tween(e, "p", 1, 200, 700);
    });
    const t4 = t3 + 1400;
    later(t4, () => {
      const hot = edges.filter((e) => e.kind === "companion");
      hot.forEach((e, i) => { tween(e, "p", 1, i * 120, 600); if (e.hot) pulse(e, true, 600 + i * 120); });
      say(supportCaption(model));
    });
    const t5 = t4 + 1700;
    later(t5, () => {
      for (const c of model.cands) {
        const n = nodes.get("m:" + c.sid);
        if (c.score - c.base > 1e-6) { tween(n, "score", c.score, 0, 700); n.glow = 1; tween(n, "glow", 0, 900, 900); }
      }
      placeMain(model.cands, 30, "score"); moveToTargets(300, 800);
    });
  }

  function sayStage2NoFamily(model) {
    const t = [...model.cands].sort((a, b) => b.score - a.score)[0];
    return `<b>Result.</b> ${esc(t.sid)} ranks first with score ${t.score.toFixed(2)}. A typed search has no family links, so there is no graph step. Open a family report to see it.`;
  }

  function supportCaption(model) {
    const lines = [];
    for (const c of model.cands) {
      const sup = c.support.filter((x) => x.score >= model.minSupport);
      if (!sup.length) continue;
      const parts = sup.map((x) => `${(model.w * x.score).toFixed(2)} via ${esc(x.via)} (best match for ${esc(x.relName)})`).join(" + ");
      lines.push(`<b>${esc(c.sid)}</b>: ${c.base.toFixed(2)} + ${parts} = <b>${c.score.toFixed(2)}</b>`);
      if (lines.length === 2) break;
    }
    const head = `<b>4 · Arrived together.</b> A record gets support when a relative's strong match (base score ≥ ${model.minSupport}) arrived at the shelter with it. Support = ${model.w} × that score.`;
    return head + (lines.length ? "<br>" + lines.join("<br>") : "<br>No candidate here arrived with a relative's strong match, so the graph leaves the order alone.");
  }

  function playConfirm(model, sid, prevRanks) {
    // If the search story is still playing, jump it to its end state first.
    if ((timers.length || tweens.length) && lastModel) showStatic(lastModel);
    lastModel = model;
    // Keep the scene; update it to the new real state.
    const cn = nodes.get("m:" + sid);
    if (!cn) return playSearch(model);
    for (const n of nodes.values()) { n.move = null; }
    cn.confirmed = true; tween(cn, "score", 2.0, 0, 600);
    for (const n of nodes.values()) if (n.kind === "cand" && n !== cn) { tween(n, "shown", 0, 0, 500); tween(n, "score", 0, 0, 500); }
    placeMainConfirmed(cn);
    say(`<b>Confirmed ${esc(cn.label)}.</b> Its score becomes 2.0, the other candidates drop out, and the record is taken for everyone else. Confidence now flows along ARRIVED WITH links to the relatives.`);
    // Rebuild the relatives' columns from the new rankings.
    const old = new Map([...nodes].filter(([, n]) => n.kind === "rcand"));
    edges = edges.filter((e) => e.kind !== "candidate" && e.kind !== "companion");
    const { rels, top } = layout(model);
    for (const r of rels) {
      for (const c of r.cands) {
        const id = `r:${r.rid}:${c.sid}`;
        const existed = nodes.has(id);
        const n = ensure(id, { kind: "rcand", x: X.rcand, w: W.rcand, h: H.rcand, label: c.label, confirmed: c.confirmed, isTrue: c.isTrue });
        if (!existed) { n.shown = 0; n.score = c.prevScore ?? 0; n.fresh = true; }
        n.target = c.score;
        const was = (prevRanks[r.rid] || []).indexOf(c.sid);
        n.newRank = r.cands.indexOf(c) + 1;
        n.move = was < 0 ? "▲ new" : was + 1 > n.newRank ? `▲ was #${was + 1}` : was + 1 < n.newRank ? `▼ was #${was + 1}` : null;
        old.delete(id);
        edges.push({ id: `rc:${r.rid}:${c.sid}`, a: id, b: "rel:" + r.rid, kind: "candidate", p: 1, dim: c.base < model.minSupport });
      }
    }
    for (const n of old.values()) { tween(n, "shown", 0, 0, 400); later(450, () => nodes.delete(n.id)); }
    placeRel(rels, top);
    for (const n of nodes.values()) if (n.fresh) { n.y = n.ty; n.fresh = false; }
    addCompanionEdges(model);
    const fromConfirmed = edges.filter((e) => e.kind === "companion" && e.a === "m:" + sid);
    fromConfirmed.forEach((e, i) => { e.hot = true; e.dim = false; tween(e, "p", 1, 200 + i * 100, 500); pulse(e, false, 500 + i * 150, COL.accent); });
    edges.filter((e) => e.kind === "companion" && e.a !== "m:" + sid).forEach((e) => (e.p = 0));
    later(1300, () => {
      for (const r of rels) for (const c of r.cands) {
        const n = nodes.get(`r:${r.rid}:${c.sid}`);
        tween(n, "shown", 1, 0, 400); tween(n, "score", c.score, 0, 800);
        if (fromConfirmed.some((e) => e.b === n.id)) { n.glow = 1; tween(n, "glow", 0, 900, 1000); }
        n.rank = n.newRank;
      }
      moveToTargets(200, 900);
      const best = rels.map((r) => {
        const truthy = r.cands.find((c) => c.isTrue) || r.cands[0];
        const n = truthy && nodes.get(`r:${r.rid}:${truthy.sid}`);
        return n && n.move ? `${esc(r.label.split(" · ")[1] || r.rid)}: ${esc(truthy.sid)} ${esc(n.move.replace("▲ ", "").replace("▼ ", ""))} → #${n.newRank}` : null;
      }).filter(Boolean);
      say(`<b>Relatives re-ranked through the graph.</b> Records that arrived with ${esc(cn.label)} gain ${model.w} × 2.0 = ${(model.w * 2).toFixed(2)}.` + (best.length ? "<br>" + best.slice(0, 3).join("<br>") : ""));
    });
  }

  function placeMainConfirmed(cn) {
    const h0 = 40 + (Math.max(4, 1) - 1) * 28;
    cn.rank = 1; tween(cn, "y", h0, 100, 700);
  }

  function showStatic(model) { lastModel = model; buildScene(model); edges.forEach((e) => { if (e.kind === "companion") e.p = 1; }); for (const n of nodes.values()) { n.shown = 1; n.lit = 1; } for (const e of edges) e.p = 1; for (const c of model.cands) nodes.get("m:" + c.sid).score = c.score; placeMain(model.cands, 30, "score"); for (const n of nodes.values()) if (n.ty !== undefined) n.y = n.ty; render(now()); }

  return {
    playSearch, playConfirm, showStatic,
    replay() { if (lastModel) playSearch(lastModel); },
  };
}
