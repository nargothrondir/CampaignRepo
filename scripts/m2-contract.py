"""Check v1 signatures against the M0 registry, route exports and source vocabulary."""
import csv
import re
import runpy
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
COLUMNS = "method path fixture request success errors".split()
# Handlers delegate some shapes. Keep references narrow to catch field renames.
HELPERS = {
    "graph": ["campaign-graph"],
    "investigation": ["investigation"],
    "foundry": ["foundry-stage"],
    "repair": ["repair"],
    "sync": ["sync-queue"],
}
SPECIAL = {"zip", "bytes", "html", "redirect", "empty"}


def registry():
    m0 = runpy.run_path(str(ROOT / "scripts/m0-routes.py"))
    m0["main"]()
    expected = {}
    for line in (ROOT / "docs/m0/routes.md").read_text().splitlines():
        if not line.startswith("| `/"):
            continue
        path, verbs, _, group, _ = map(str.strip, line.strip("|").split("|"))
        for verb in verbs.split():
            fixture = {"P/M": "P" if verb == "GET" else "M",
                       "U/O": "O" if verb == "DELETE" else "U"}.get(group, group)
            expected[verb, path.strip("`")] = fixture
    return expected


def validate(path, fixture, request, success, errors):
    if fixture == "X":
        return (request, success, errors) == ("-", "-", "404")
    if not re.fullmatch(r"-|[45]\d\d(?:/[45]\d\d)*", errors):
        return False
    source = (ROOT / "app" / path[1:] / "route.ts").read_text()
    for helper in HELPERS.get(path.split("/")[-1], []):
        source += "\n" + (ROOT / f"lib/{helper}.ts").read_text()
    for response, group in ((False, request), (True, success)):
        if group == "-" and not response:
            continue
        for variant in group.split("/"):
            if response:
                variant = re.sub(r"^(202|207|303|307):", "", variant)
                if variant in SPECIAL:
                    continue
            for key in variant.split(","):
                if not re.fullmatch(r"[?@]?[a-zA-Z][a-zA-Z0-9_-]*", key):
                    return False
                if not re.search(r"\b" + key.lstrip("@?") + r"\b", source, re.I):
                    print(f"Review field {key}")
                    return False
    return success != "-"


def main():
    expected = registry()
    count = len(expected)
    with (ROOT / "docs/m2/contracts-v1.tsv").open(newline="") as stream:
        reader = csv.reader(stream, delimiter="\t")
        if next(reader) != COLUMNS:
            raise SystemExit("Wrong v1 columns")
        for method, path, fixture, request, success, errors in reader:
            if expected.pop((method, path), None) != fixture or not validate(
                path, fixture, request, success, errors
            ):
                raise SystemExit(f"Review v1 contract for {method} {path}")
    if expected:
        raise SystemExit(f"Missing contracts for {list(expected)}")
    print(f"v1 contract inventory checked for {count} explicit methods")


if __name__ == "__main__":
    main()
