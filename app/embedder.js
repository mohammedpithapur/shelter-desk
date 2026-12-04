// Static text embedder, a JavaScript port of shelterdesk/embedder.py (same assets, same algorithm):
// WordLlama l2-supercat 256-d token table (MIT), int8 per-row quantised, BPE tokens, mean, L2 normalise.
export const DIM = 256;

export async function createEmbedder(load) {
  // load(name, kind) -> ArrayBuffer for kind 'bin', string for kind 'text'
  const vocab = JSON.parse(await load("vocab.json", "text"));
  const merges = (await load("merges.txt", "text")).split("\n");
  const rank = new Map();
  merges.forEach((m, i) => rank.set(m, i));
  const q = new Int8Array(await load("emb_int8.bin", "bin"));
  const scale = new Float32Array(await load("emb_scale.bin", "bin"));
  const cache = new Map();

  function bpe(word) {
    let parts = Array.from(word);
    while (parts.length > 1) {
      let best = -1, bi = -1;
      for (let i = 0; i < parts.length - 1; i++) {
        const r = rank.get(parts[i] + " " + parts[i + 1]);
        if (r !== undefined && (best < 0 || r < best)) { best = r; bi = i; }
      }
      if (best < 0) break;
      parts.splice(bi, 2, parts[bi] + parts[bi + 1]);
    }
    return parts;
  }

  function tokenIds(text) {
    const s = "▁" + text.toLowerCase().trim().split(" ").join("▁");
    const ids = [];
    for (const p of bpe(s)) {
      if (p in vocab) ids.push(vocab[p]);
      else for (const b of new TextEncoder().encode(p)) ids.push(vocab["<0x" + b.toString(16).toUpperCase().padStart(2, "0") + ">"]);
    }
    return ids;
  }

  function embed(text) {
    if (cache.has(text)) return cache.get(text);
    const ids = tokenIds(text);
    const v = new Float32Array(DIM);
    for (const id of ids) {
      const s = scale[id], off = id * DIM;
      for (let k = 0; k < DIM; k++) v[k] += q[off + k] * s;
    }
    let n = 0;
    for (let k = 0; k < DIM; k++) { v[k] /= Math.max(ids.length, 1); n += v[k] * v[k]; }
    n = Math.sqrt(n);
    const out = Array.from(v, (x) => (n > 0 ? x / n : 0));
    cache.set(text, out);
    return out;
  }
  return { embed, tokenIds };
}
