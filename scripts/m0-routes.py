"""Check the M0 explicit route registry against the UX06 Next.js source tree."""
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
VERBS = {"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"}


def handlers():
    for file in sorted((ROOT / "app").rglob("route.*")):
        if file.suffix not in {".js", ".ts", ".jsx", ".tsx", ".mjs"}:
            continue
        src = file.read_text()
        names = re.findall(r"export\s+(?:async\s+)?(?:function|const)\s+(\w+)", src)
        for group in re.findall(r"export\s*\{([^}]+)\}", src):
            names.extend(item.split()[-1] for item in group.split(",") if item.strip())
        methods = [name for name in names if name in VERBS]
        if not methods:
            raise ValueError(f"Review export syntax in {file}")
        yield "/" + file.parent.relative_to(ROOT / "app").as_posix(), methods


def main():
    recorded = {}
    for line in (ROOT / "docs/m0/routes.md").read_text().splitlines():
        if not line.startswith("| `/"):
            continue
        path, methods, team, fixture, effect = map(str.strip, line.strip("|").split("|"))
        path = path.strip("`")
        if not team or not fixture or not effect or path in recorded:
            raise ValueError(line)
        recorded[path] = methods.split()
    actual = dict(handlers())
    diff = [key for key in sorted(actual.keys() | recorded.keys()) if actual.get(key) != recorded.get(key)]
    if diff:
        raise SystemExit(f"Review route or method drift: {diff}")
    print(f"{len(actual)} route files, {sum(map(len, actual.values()))} explicit methods accounted for")


if __name__ == "__main__":
    main()
