// Viewport screenshots of the main screens (for before/after comparisons and the README).
// Usage: node tools/ui_shots.mjs <outdir> [chrome path]
import http from "node:http"; import fs from "node:fs"; import path from "node:path";
import puppeteer from "puppeteer-core";
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const out = process.argv[2] || "scratch/ui"; fs.mkdirSync(out, { recursive: true });
const types = { ".html": "text/html", ".js": "text/javascript", ".wasm": "application/wasm", ".json": "application/json", ".css": "text/css" };
const srv = http.createServer((req, res) => { let f = path.join(root, decodeURIComponent(req.url.split("?")[0])); if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, "index.html"); if (!f.startsWith(root) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); } res.writeHead(200, { "content-type": types[path.extname(f)] || "application/octet-stream" }); fs.createReadStream(f).pipe(res); }).listen(8790);
const b = await puppeteer.launch({ executablePath: process.argv[3] || "/usr/bin/google-chrome", headless: "new", args: ["--no-sandbox"] });
const errs = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function page(w, h, mobile) {
  const p = await b.newPage(); await p.setViewport({ width: w, height: h, deviceScaleFactor: 1, isMobile: !!mobile, hasTouch: !!mobile });
  p.on("pageerror", (e) => errs.push(e.message)); p.on("console", (m) => m.type() === "error" && errs.push(m.text()));
  await p.goto("http://localhost:8790/app/"); await p.waitForFunction(() => document.getElementById("status").dataset.ready, { timeout: 120000 });
  await wait(300); return p;
}
const shot = (p, n) => p.screenshot({ path: `${out}/${n}.png` });
let p = await page(1440, 900);
await shot(p, "1-welcome");
await p.click("#nav-search"); await wait(200); await p.click(".ex:nth-of-type(2)"); await p.select("#landmark", "0"); await shot(p, "2-search");
await p.click("[data-go=welcome]"); await p.click("#demo-btn"); await wait(1200); await shot(p, "3-person");
await p.click("#tab-graph"); await wait(8000); await shot(p, "4-how-found");
await p.click("#graph-confirm button[data-confirm]"); await wait(3500); await shot(p, "5-how-found-confirmed");
await p.click("#tab-matches"); await wait(2200); await shot(p, "6-confirmed");
await p.close();
p = await page(390, 844, true);
await p.click("#demo-btn"); await wait(1200); await shot(p, "7-phone");
await p.click("#results button[data-confirm]"); await wait(2200); await shot(p, "8-phone-confirmed");
await p.click("#sheet-open"); await wait(1500); await shot(p, "9-phone-family");
console.log(errs.length ? "errors: " + errs.join(" | ") : "no errors");
await b.close(); srv.close();
