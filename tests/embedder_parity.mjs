// Checks that app/embedder.js gives the same vectors as shelterdesk/embedder.py.
import fs from "node:fs"; import path from "node:path"; import { execFileSync } from "node:child_process";
import { createEmbedder } from "../app/embedder.js";
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const A = path.join(root, "shelterdesk", "assets");
const e = await createEmbedder(async (n, kind) => kind === "bin" ? fs.readFileSync(path.join(A, n)).buffer.slice(0) : fs.readFileSync(path.join(A, n), "utf8"));
const texts = ["elderly woman, grey hair, maroon sweater, walks with a stick", "Toddler, petite, holding a toy", "Mmaryam Nguyen limps on left leg", "naïve café — ünïcode ✓"];
const py = process.argv[2] || "python3";
const out = JSON.parse(execFileSync(py, ["-I", "-c", `import sys, json; sys.path.insert(0, ${JSON.stringify(root)}); from shelterdesk.embedder import Embedder; e = Embedder(); print(json.dumps([e.embed(t).tolist() for t in json.loads(sys.argv[1])]))`, JSON.stringify(texts)]).toString());
let worst = 1;
texts.forEach((t, i) => { const a = e.embed(t), b = out[i]; let d = 0; for (let k = 0; k < a.length; k++) d += a[k] * b[k]; worst = Math.min(worst, d); console.log(d.toFixed(6), t); });
if (worst < 0.9999) { console.error("FAIL: JS and Python embeddings differ"); process.exit(1); }
console.log("PASS: JS and Python embedders agree (min cosine " + worst.toFixed(6) + ")");
