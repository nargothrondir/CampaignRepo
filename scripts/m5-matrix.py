"""Reconcile M5 assignments with M0 cases, pages, route owners and M2 signatures."""
import csv
from pathlib import Path
import re
import runpy

ROOT = Path(__file__).resolve().parents[1]


def rows(path, columns):
    with path.open(encoding="utf-8", newline="") as stream:
        reader = csv.reader(stream, delimiter="\t")
        if next(reader, None) != columns.split():
            raise ValueError(f"Unexpected header in {path}")
        yield from reader


def table(path):
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.startswith("| "):
            yield [s.strip() for s in line.strip("|").split("|")]


def add(mapping, key, value):
    if key in mapping:
        raise ValueError(f"Duplicate assignment {key}")
    mapping[key] = value


def reconcile(root):
    docs = root / "docs"
    m0 = docs / "m0"
    cases = {}
    for heading, *_ in table(m0 / "features.md"):
        if match := re.fullmatch(r"([A-Z]\d\d) · (.+)", heading):
            add(cases, match[1], match[2])
    workflows = {}
    for row in table(docs / "m5/matrix.md"):
        if row[0] == "Case":
            continue
        key, owner, evidence, gap = row
        if not evidence or not gap or not owner:
            raise ValueError(f"Unassigned workflow {key}")
        add(workflows, key, owner)
    if not cases or cases != workflows:
        raise ValueError("M5 workflow inventory or owners differ from M0")

    expected = {}
    pages = {p.relative_to(root).as_posix() for p in (root / "app").rglob("page.*")
             if p.suffix in {".js", ".jsx", ".ts", ".tsx"}}
    for page, case in rows(m0 / "pages.tsv", "source primary_case"):
        if page not in pages or case not in cases:
            raise ValueError(f"Review page or case for {page}")
        pages.remove(page)
        add(expected, ("PAGE", page), (case, cases[case], "-"))
    if pages:
        raise ValueError(f"Unassigned pages {sorted(pages)}")

    owners = {row[0].strip("`"): row[2] for row in table(m0 / "routes.md")
              if row[0].startswith("`/")}
    for verb, path, fixture, _, _, _ in rows(
            docs / "m2/contracts-v1.tsv", "method path fixture request success errors"):
        add(expected, (verb, path), (None, owners[path], fixture))
    total = len(expected)
    for verb, path, case, owner, fixture, evidence in rows(
            docs / "m5/matrix.tsv", "method surface case owner fixture evidence"):
        key = verb, path
        default = expected.pop(key, None)
        if case not in cases or not default or default != (
                case if verb == "PAGE" else None, owner, fixture):
            raise ValueError(f"Review assignment for {key}")
        valid = {"open", "M3-browser"} if verb == "PAGE" else {"open", "M3-denial"}
        if verb == "GET" and fixture != "X":
            valid.add("M3-read")
        if evidence not in valid:
            raise ValueError(f"Review evidence for {key}")
    if expected:
        raise ValueError(f"Missing surfaces {sorted(expected)}")
    print(f"{len(cases)} workflows and {total} surfaces assigned. Behavioral parity remains open.")


if __name__ == "__main__":
    runpy.run_path(str(ROOT / "scripts/m2-contract.py"))["main"]()
    reconcile(ROOT)
