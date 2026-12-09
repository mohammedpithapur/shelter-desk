"""Build a flat, self-contained static copy of the app in dist/ (for any static host).
    python tools/build_static.py"""
import os, shutil
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
dist = os.path.join(root, "dist")
shutil.rmtree(dist, ignore_errors=True)
shutil.copytree(os.path.join(root, "app"), dist)
for d in ("queries", os.path.join("shelterdesk", "assets")):
    shutil.copytree(os.path.join(root, d), os.path.join(dist, d))
os.makedirs(os.path.join(dist, "data")); shutil.copy(os.path.join(root, "data", "demo.json"), os.path.join(dist, "data"))
shutil.copy(os.path.join(root, "data", "demo_vectors.bin"), os.path.join(dist, "data"))
idx = os.path.join(dist, "index.html")
html = open(idx).read().replace("<head>", '<head>\n  <meta name="data-root" content="./">', 1)
open(idx, "w").write(html)
print("built", dist)
