"""Static text embedder (WordLlama l2-supercat 256-d token table, int8-quantised).

Mean of token vectors, BPE tokenisation. The same assets and algorithm are used by
the browser app (app/embedder.js) so the benchmark and the app agree.
"""
import json, os
import numpy as np

_A = os.path.join(os.path.dirname(__file__), "assets")
DIM = 256


class Embedder:
    def __init__(self):
        self.vocab = json.load(open(os.path.join(_A, "vocab.json"), encoding="utf8"))
        merges = open(os.path.join(_A, "merges.txt"), encoding="utf8").read().split("\n")
        self.rank = {tuple(m.split(" ")): i for i, m in enumerate(merges)}
        q = np.fromfile(os.path.join(_A, "emb_int8.bin"), dtype=np.int8).reshape(-1, DIM)
        s = np.fromfile(os.path.join(_A, "emb_scale.bin"), dtype=np.float32)
        self.table = q.astype(np.float32) * s[:, None]
        self._cache = {}

    def _bpe(self, word):
        parts = list(word)
        while len(parts) > 1:
            best, bi = None, -1
            for i in range(len(parts) - 1):
                r = self.rank.get((parts[i], parts[i + 1]))
                if r is not None and (best is None or r < best):
                    best, bi = r, i
            if best is None:
                break
            parts[bi:bi + 2] = [parts[bi] + parts[bi + 1]]
        return parts

    def token_ids(self, text):
        s = "▁" + text.lower().strip().replace(" ", "▁")
        ids = []
        for p in self._bpe(s):
            if p in self.vocab:
                ids.append(self.vocab[p])
            else:
                ids.extend(self.vocab["<0x%02X>" % b] for b in p.encode("utf8"))
        return ids

    def embed(self, text):
        if text in self._cache:
            return self._cache[text]
        ids = self.token_ids(text)
        v = self.table[ids].mean(axis=0) if ids else np.zeros(DIM, dtype=np.float32)
        n = np.linalg.norm(v)
        v = (v / n if n > 0 else v).astype(np.float32)
        self._cache[text] = v
        return v
