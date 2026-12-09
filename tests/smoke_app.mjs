// Headless smoke test of the browser app: boot, open the featured report, confirm the true match,
// check the relative's true match moves up. Usage: node tests/smoke_app.mjs [chrome path]
import http from "node:http"; import fs from "node:fs"; import path from "node:path";
import puppeteer from "puppeteer-core";
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm", ".json": "application/json", ".css": "text/css", ".cypher": "text/plain", ".txt": "text/plain" };
const srv = http.createServer((req, res) => {
  let f = path.join(root, decodeURIComponent(req.url.split("?")[0]));
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, "index.html");
  if (!f.startsWith(root) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": types[path.extname(f)] || "application/octet-stream" }); fs.createReadStream(f).pipe(res);
}).listen(8788);
const b = await puppeteer.launch({ executablePath: process.argv[2] || "/usr/bin/google-chrome", headless: "new", args: ["--no-sandbox", "--disable-gpu"] });
const p = await b.newPage(); await p.setViewport({ width: 1400, height: 950 });
const errors = [];
p.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
p.on("pageerror", (e) => errors.push(e.message));
let ok = true; const check = (c, msg) => { console.log((c ? "PASS " : "FAIL ") + msg); ok &&= c; };
await p.goto("http://localhost:8788/app/");
await p.waitForFunction(() => document.getElementById("status").dataset.ready, { timeout: 240000 });
await p.waitForFunction(() => document.getElementById("status").dataset.offline || document.getElementById("status").dataset.ready === "error", { timeout: 240000 });
const st = await p.$eval("#status", (e) => e.dataset.ready + " " + e.title); console.log(st);
check(st.startsWith("1 "), "app boots");
await p.setOfflineMode(true);  // everything after boot must work with no network
const shots = process.env.SHOTS; if (shots) await p.screenshot({ path: shots + "/1-ready.png" });
const demo = JSON.parse(fs.readFileSync(path.join(root, "data/demo.json")));
const { first_rid, relative_rid } = demo.featured;
await p.click("#nav-search");
await p.type("#report-filter", first_rid);
await p.click(`button[data-rid="${first_rid}"]`);
await p.waitForSelector("#results li.match");
const relRank = async () => p.evaluate((rid, sid) => { const box = [...document.querySelectorAll("#family .rel")].find((d) => d.querySelector("button[data-open='" + rid + "']")); return [...box.querySelectorAll("li")].findIndex((li) => li.dataset.sid === sid) + 1; }, relative_rid, demo.truth[relative_rid]);
const before = await relRank(); console.log("relative true match rank before:", before);
if (shots) await p.screenshot({ path: shots + "/2-results.png" });
// Graph view: draws the real candidates and, after the animation, the real fused scores.
check(await p.$eval("#welcome", (e) => e.hidden), "opening a report replaces the welcome screen");
await p.click("#tab-graph");
await p.waitForFunction(() => !document.getElementById("graph-panel").hidden && document.querySelectorAll("#graph .gv-n").length > 5);
await new Promise((r) => setTimeout(r, 7500));
const gv = await p.evaluate(() => ({ text: document.getElementById("graph").textContent, cap: document.getElementById("graph-caption").textContent,
  cards: [...document.querySelectorAll("#results li.match")].map((c) => c.dataset.sid) }));
if (shots) await p.screenshot({ path: shots + "/2b-graph.png" });
await p.click("#tab-matches");
check(gv.cards.every((sid) => gv.text.includes(sid)), "graph view shows every candidate in the result list");
check(/Arrived together|order stays/.test(gv.cap), "graph view reaches the arrived-together step");
const trueSid = demo.truth[first_rid];
check(await p.$(`#results button[data-confirm="${trueSid}"]`) !== null, "true match is in the top 5 for the featured report");
await p.click(`#results button[data-confirm="${trueSid}"]`);
await p.waitForSelector("#results li.match.confirmed");
await p.click("#tab-graph");
await new Promise((r) => setTimeout(r, 3500));
const cap2 = await p.$eval("#graph-caption", (e) => e.textContent);
check(cap2.includes("family re-ranked") && (await p.$eval("#graph", (e) => e.textContent)).includes(demo.truth[relative_rid]), "graph view shows the relative's true record after confirm");
await p.click("#tab-matches");
const after = await relRank(); console.log("relative true match rank after:", after);
check(after === 1 && (before === 0 || before > 1), "confirming moves the relative's true match to #1");
if (shots) await p.screenshot({ path: shots + "/3-confirmed.png" });
await p.click(`#results button[data-undo]`);
await p.waitForFunction(() => !document.querySelector("#results li.match.confirmed") && document.querySelector("#results button[data-confirm]"));
check(await relRank() === before, "Undo restores the relative's list");
await p.click("#nav-search");
await p.$eval("#desc", (e) => (e.value = ""));
await p.type("#desc", "elderly man with a white beard and a walking stick, last seen near the railway station");
await p.click("#free-form button[type=submit]");
await p.waitForSelector("#results li");
const n = await p.$$eval("#results li.match", (l) => l.length);
check(n > 0, `typed search returns candidates (${n})`);
if (shots) await p.screenshot({ path: shots + "/4-typed.png" });
await p.click("#nav-search");
await p.$eval("#desc", (e) => (e.value = ""));
await p.type("#desc", "someone with a red umbrella and a grey backpack");
await p.select("#sex", ""); await p.$eval("#age", (e) => (e.value = ""));
await p.click("#free-form button[type=submit]");
await p.waitForSelector("#results li");
const n2 = await p.$$eval("#results li.match", (l) => l.length);
check(n2 > 0, `typed search with sex and age unknown returns candidates (${n2})`);
check(true, "all of the above ran with the network off");
check(errors.length === 0, "no console errors" + (errors.length ? ": " + errors.join(" | ") : ""));
await b.close(); srv.close(); process.exit(ok ? 0 : 1);
