"""Build the small static text embedder used by Shelter Desk from WordLlama (MIT).

Reads the token-embedding table and BPE tokenizer shipped inside the `wordllama`
PyPI wheel, quantises the table to int8 (per-row scale), and writes:
  shelterdesk/assets/emb_int8.bin      int8 [32000 x 256]
  shelterdesk/assets/emb_scale.bin     float32 [32000]
  shelterdesk/assets/vocab.json        {token: id}
  shelterdesk/assets/merges.txt        BPE merges, one "a b" per line
Run once:  python tools/build_embedder_assets.py   (needs `pip install wordllama safetensors`)
"""
import json, os
import numpy as np
import wordllama
from safetensors import safe_open

src = os.path.dirname(wordllama.__file__)
out = os.path.join(os.path.dirname(__file__), "..", "shelterdesk", "assets")
os.makedirs(out, exist_ok=True)
cfg = json.load(open(os.path.join(src, "tokenizers", "l2_supercat_tokenizer_config.json")))
with safe_open(os.path.join(src, "weights", "l2_supercat_256.safetensors"), "np") as f:
    E = f.get_tensor("embedding.weight").astype(np.float32)
scale = np.abs(E).max(axis=1) / 127.0
scale[scale == 0] = 1.0
Q = np.clip(np.round(E / scale[:, None]), -127, 127).astype(np.int8)
Q.tofile(os.path.join(out, "emb_int8.bin"))
scale.astype(np.float32).tofile(os.path.join(out, "emb_scale.bin"))
json.dump(cfg["model"]["vocab"], open(os.path.join(out, "vocab.json"), "w"), ensure_ascii=False)
open(os.path.join(out, "merges.txt"), "w", encoding="utf8").write("\n".join(cfg["model"]["merges"]))
err = np.abs(Q.astype(np.float32) * scale[:, None] - E).max()
print("rows", E.shape, "max abs quantisation error", float(err))
