"""Reconcile M5 assignments with M0 cases, pages, route owners and M2 signatures."""
from collections import Counter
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
    statuses = Counter()
    for row in table(docs / "m5/matrix.md"):
        if row[0] == "Case":
            continue
        key, owner, evidence, gap = row
        if not evidence or not gap or not owner:
            raise ValueError(f"Unassigned workflow {key}")
        if evidence == "Open":
            statuses["open"] += 1
        elif evidence.startswith("Partial · ") and evidence.removeprefix("Partial · ").strip():
            statuses["partial"] += 1
        else:
            raise ValueError(f"Review workflow status for {key}")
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
    coverage = {"PAGE": Counter(), "HTTP": Counter()}
    for verb, path, case, owner, fixture, evidence in rows(
            docs / "m5/matrix.tsv", "method surface case owner fixture evidence"):
        key = verb, path
        default = expected.pop(key, None)
        if case not in cases or not default or default != (
                case if verb == "PAGE" else None, owner, fixture):
            raise ValueError(f"Review assignment for {key}")
        group = "PAGE" if verb == "PAGE" else "HTTP"
        if evidence == "open":
            coverage[group]["open"] += 1
            continue
        if verb == "PAGE":
            valid = {"M3-browser", "M5-browser", "M52-browser", "M5-code"}
        else:
            valid = {"M3-denial", "M5-denial", "M52-denial"}
            if fixture != "X":
                valid.update({"M5-http", "M52-http", "M5-code"})
                if verb == "GET":
                    valid.add("M3-read")
        tags = evidence.split(",")
        if not set(tags) <= valid or len(tags) != len({t.split("-")[0] for t in tags}):
            raise ValueError(f"Review evidence for {key}")
        if any(t.endswith(("-read", "-http", "-browser")) for t in tags):
            coverage[group]["positive"] += 1
        elif any(t.endswith("-denial") for t in tags):
            coverage[group]["denial only"] += 1
        else:
            coverage[group]["code only"] += 1
    if expected:
        raise ValueError(f"Missing surfaces {sorted(expected)}")
    print("Workflows", dict(statuses))
    for group, counts in coverage.items():
        print(group, dict(counts))
    print(f"{len(cases)} workflows and {total} surfaces assigned. Behavioral parity remains open.")


if __name__ == "__main__":
    runpy.run_path(str(ROOT / "scripts/m2-contract.py"))["main"]()
    reconcile(ROOT)
