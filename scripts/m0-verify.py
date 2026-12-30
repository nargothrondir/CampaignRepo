"""Check pinned inputs, UI registration and optional offline Docker archive."""
import hashlib
import json
import subprocess
import sys
import tarfile
from pathlib import Path

root = Path(__file__).resolve().parents[1]
docs = root / "docs/m0"
if len(sys.argv) > 2:
    raise SystemExit("usage: m0-verify.py [ux06-amd64.tar.gz]")

inputs = (docs / "inputs.sha256").read_text().splitlines()

def require(ok, name):
    if not ok:
        raise ValueError(name)

for line in inputs:
    expected, path = line.split("  ", 1)
    require(hashlib.sha256((root / path).read_bytes()).hexdigest() == expected, path)
pages = {}
for line in (docs / "pages.tsv").read_text().splitlines()[1:]:
    path, case = line.split("\t")
    require(path not in pages and "| "+case+" ·" in (docs/"features.md").read_text(), line)
    pages[path] = case
actual = {p.relative_to(root).as_posix() for p in (root/"app").rglob("page.*")
          if p.suffix in {".js", ".jsx", ".ts", ".tsx"}}
require(actual == set(pages), actual.symmetric_difference(pages))
subprocess.run([sys.executable, root/"scripts/m0-routes.py"], check=True)
print(len(inputs), "pinned inputs and", len(pages), "pages verified")

if len(sys.argv) == 2:
    path = Path(sys.argv[1])
    with path.open("rb") as f:
        require(hashlib.file_digest(f, "sha256").hexdigest() ==
                (docs/"archive.sha256").read_text().split()[0], "archive digest")
    blobs = {}
    with tarfile.open(path, "r|gz") as archive:
        for entry in archive:
            if not entry.isfile() or not entry.name.startswith("blobs/sha256/"):
                continue
            stream = archive.extractfile(entry)
            if entry.size < 65536:
                raw = stream.read()
                digest = hashlib.sha256(raw).hexdigest()
            else:
                raw = None
                digest = hashlib.file_digest(stream, "sha256").hexdigest()
            require(entry.name == "blobs/sha256/"+digest, entry.name)
            blobs["sha256:"+digest] = (entry.size,raw)
    image = json.loads((docs/"runtime.json").read_text())["image"]
    def check(desc):
        size, body = blobs[desc["digest"]]
        require(desc["size"] == size, desc["digest"])
        if desc["mediaType"].endswith(("index.v1+json","manifest.v1+json")):
            obj = json.loads(body)
            for item in obj["manifests"] if "manifests" in obj else [obj["config"],*obj["layers"]]:
                check(item)
    index = json.loads(blobs[image][1])
    require(any(d.get("platform",{}).get("architecture")=="amd64" for d in index["manifests"]), image)
    for child in index["manifests"]:
        check(child)
    print(len(blobs), "blobs verified for", image)
