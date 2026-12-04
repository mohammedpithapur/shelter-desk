// Screenshots of the graph view at each animation step (for checking and for the submission).
// Usage: node tools/graph_shots.mjs <outdir> [report id]
import http from "node:http"; import fs from "node:fs"; import path from "node:path";
import puppeteer from "puppeteer-core";
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const out = process.argv[2] || "scratch/gshots"; fs.mkdirSync(out, { recursive: true });
const types = { ".html": "text/html", ".js": "text/javascript", ".wasm": "application/wasm", ".json": "application/json", ".css": "text/css" };
const srv = http.createServer((req, res) => { let f = path.join(root, decodeURIComponent(req.url.split("?")[0])); if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, "index.html"); if (!f.startsWith(root) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); } res.writeHead(200, { "content-type": types[path.extname(f)] || "application/octet-stream" }); fs.createReadStream(f).pipe(res); }).listen(8789);
const b = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: "new", args: ["--no-sandbox"] });
const p = await b.newPage(); await p.setViewport({ width: 1440, height: 1000, deviceScaleFactor: 1 });
const errs = []; p.on("pageerror", (e) => errs.push(e.message)); p.on("console", (m) => m.type() === "error" && errs.push(m.text()));
await p.goto("http://localhost:8789/app/"); await p.waitForFunction(() => /Ready|Error/.test(document.getElementById("status").textContent), { timeout: 120000 });
const demo = JSON.parse(fs.readFileSync(path.join(root, "data/demo.json")));
const rid = process.argv[3] || demo.featured.first_rid;
await p.click("#tab-reports"); await p.type("#report-filter", rid); await p.click(`button[data-rid="${rid}"]`);
if (await p.$("#tab-graph")) await p.click("#tab-graph");
const shot = async (name) => { const el = await p.$("#graph-panel"); await el.screenshot({ path: `${out}/${name}.png` }); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (const [ms, name] of [[900, "a-searches"], [2600, "b-fused"], [3800, "c-family"], [5200, "d-support"], [7500, "e-final"]]) { await wait(ms - (globalThis.__t || 0)); globalThis.__t = ms; await shot(name); }
const sid = demo.truth[rid];
await p.click((await p.$("#graph-confirm button")) ? "#graph-confirm button" : `button[data-confirm="${sid}"]`);
globalThis.__t = 0;
for (const [ms, name] of [[700, "f-confirm-pulse"], [1600, "g-confirm-move"], [4000, "h-confirm-final"]]) { await wait(ms - globalThis.__t); globalThis.__t = ms; await shot(name); }
await p.click("#tab-free"); await p.$eval("#desc", (e) => (e.value = ""));
await p.type("#desc", "elderly man with a white beard and a walking stick, last seen near the railway station");
await p.click("#free-form button[type=submit]"); if (await p.$("#tab-graph")) await p.click("#tab-graph"); await wait(6000); await shot("i-typed");
console.log("errors:", errs.length ? errs : "none");
await b.close(); srv.close();
