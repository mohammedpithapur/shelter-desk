// Viewport screenshots of the main screens (for before/after comparisons and the README).
// Usage: node tools/ui_shots.mjs <outdir> [width] [height]
import http from "node:http"; import fs from "node:fs"; import path from "node:path";
import puppeteer from "puppeteer-core";
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const out = process.argv[2] || "scratch/ui"; fs.mkdirSync(out, { recursive: true });
const W = +(process.argv[3] || 1440), H = +(process.argv[4] || 900);
const types = { ".html": "text/html", ".js": "text/javascript", ".wasm": "application/wasm", ".json": "application/json", ".css": "text/css" };
const srv = http.createServer((req, res) => { let f = path.join(root, decodeURIComponent(req.url.split("?")[0])); if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, "index.html"); if (!f.startsWith(root) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); } res.writeHead(200, { "content-type": types[path.extname(f)] || "application/octet-stream" }); fs.createReadStream(f).pipe(res); }).listen(8790);
const b = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: "new", args: ["--no-sandbox"] });
const p = await b.newPage(); await p.setViewport({ width: W, height: H });
const errs = []; p.on("pageerror", (e) => errs.push(e.message)); p.on("console", (m) => m.type() === "error" && errs.push(m.text()));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
await p.goto("http://localhost:8790/app/"); await p.waitForFunction(() => /Ready|Error/.test(document.getElementById("status").textContent), { timeout: 120000 });
await wait(300); await p.screenshot({ path: `${out}/1-first-load.png` });
const demo = JSON.parse(fs.readFileSync(path.join(root, "data/demo.json")));
const rid = demo.featured.first_rid;
const newUi = await p.$("#demo-btn");
if (newUi) {
  await p.click("#demo-btn"); await wait(8000); await p.screenshot({ path: `${out}/2-demo-graph.png` });
  await p.click("#tab-matches"); await wait(300); await p.screenshot({ path: `${out}/3-matches.png` });
  await p.click("#tab-graph"); await wait(8000);
  await p.click(`#graph-confirm button[data-confirm]`); await wait(4500); await p.screenshot({ path: `${out}/4-confirmed-graph.png` });
  await p.click("#tab-matches"); await wait(300); await p.screenshot({ path: `${out}/5-confirmed-matches.png` });
} else {
  await p.click("#tab-reports"); await p.type("#report-filter", rid); await p.click(`button[data-rid="${rid}"]`);
  await wait(8000); await p.screenshot({ path: `${out}/2-family-open.png` });
  await p.click(`button[data-confirm="${demo.truth[rid]}"]`); await wait(4000);
  await p.screenshot({ path: `${out}/3-confirmed.png` });
}
await p.click("#tab-free"); await p.$eval("#desc", (e) => (e.value = ""));
await p.type("#desc", "elderly man with a white beard and a walking stick, last seen near the railway station");
await p.click("#free-form button[type=submit]"); await wait(1500); await p.screenshot({ path: `${out}/6-typed.png` });
await p.setViewport({ width: 390, height: 844, isMobile: true }); await wait(500); await p.screenshot({ path: `${out}/7-phone.png` });
console.log("errors:", errs.length ? errs : "none");
await b.close(); srv.close();
