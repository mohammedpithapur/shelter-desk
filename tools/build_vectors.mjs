// Precompute the description embeddings of data/demo.json, so the app can start without the 9 MB embedder.
// Writes data/demo_vectors.bin: float32, 256 per record, shelter records first, then reports, in demo.json order.
// The vectors are exactly what app/embedder.js returns, so search results do not change.
// Usage: node tools/build_vectors.mjs   (rerun whenever data/demo.json or the embedder changes)
import fs from "node:fs"; import path from "node:path";
import { createEmbedder, DIM } from "../app/embedder.js";
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const emb = await createEmbedder(async (n, kind) => {
  const b = fs.readFileSync(path.join(root, "shelterdesk/assets", n));
  return kind === "bin" ? b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) : b.toString("utf8");
});
const data = JSON.parse(fs.readFileSync(path.join(root, "data/demo.json")));
const recs = [...data.shelter, ...data.reports];
const out = new Float32Array(recs.length * DIM);
recs.forEach((r, i) => out.set(emb.embed(r.description), i * DIM));
fs.writeFileSync(path.join(root, "data/demo_vectors.bin"), Buffer.from(out.buffer));
console.log(`data/demo_vectors.bin: ${recs.length} vectors, ${(out.byteLength / 1e6).toFixed(2)} MB`);
