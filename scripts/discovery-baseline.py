"""Linux, Python 3.11+. Run from an isolated build as described in docs/performance.md."""
import argparse
import base64
import http.client
import io
import json
import math
import os
from pathlib import Path
import secrets
import shutil
import socket
import sqlite3
import subprocess
import tempfile
import time
import zipfile
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager

clock = time.monotonic
server = Path(".next/standalone/server.js").resolve(strict=True)


@contextmanager
def instance(root, db, campaigns=None):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    env = dict(PATH=os.environ["PATH"], HOME=str(root), HOSTNAME="127.0.0.1",
               PORT=str(port), NEXT_TELEMETRY_DISABLED="1", CAMPAIGNREPO_DB=str(db))
    if campaigns:
        env.update(CAMPAIGNREPO_ROOT=str(campaigns), APP_URL=f"http://127.0.0.1:{port}",
                   CAMPAIGNREPO_IMPORTS="1")
    started = clock()
    proc = subprocess.Popen(["node", server], env=env)
    cookie = ""

    def request(path, data=None):
        nonlocal cookie
        begin = clock()
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=60)
        try:
            conn.request("GET" if data is None else "POST", path,
                         None if data is None else json.dumps(data),
                         {"Content-Type": "application/json", "Cookie": cookie, "Origin": f"http://127.0.0.1:{port}"})
            res = conn.getresponse()
            body = res.read()
            ms = (clock() - begin) * 1000
            if res.status != 200:
                raise RuntimeError((path, res.status, body[:120]))
            if res.getheader("Set-Cookie"):
                cookie = res.getheader("Set-Cookie").split(";", 1)[0]
            return round(ms, 2), body
        finally:
            conn.close()

    try:
        while True:
            try:
                request("/login")
                break
            except ConnectionRefusedError:
                if proc.poll() is not None or clock() - started > 30:
                    raise
                time.sleep(.02)
        print("login_ready_ms", round((clock() - started) * 1000))
        yield proc, request
    finally:
        proc.terminate()
        proc.wait(timeout=15)


def resources(proc):
    base = Path(f"/proc/{proc.pid}")
    stat = (base / "stat").read_text().rsplit(")", 1)[1].split()
    cpu = (int(stat[11]) + int(stat[12])) / os.sysconf("SC_CLK_TCK")
    mem = {}
    for line in (base / "status").read_text().splitlines():
        if line.startswith(("VmRSS:", "VmHWM:")):
            key, value, unit = line.split()
            mem[key[:-1]] = round(float(value) / 1024, 1)
    return clock(), cpu, mem


def report(proc, before, label):
    end, cpu, mem = resources(proc)
    print(label, mem, "one_core_pct", round((cpu - before[1]) * 100 / (end - before[0]), 2))


def seed(folder, n):
    wiki = folder / "wiki"
    for i in range(n):
        category = ("npc", "npc", "npc", "location", "event")[i % 5]
        links = " ".join(f"[[Entry-{(i+j) % n}]]" for j in (1, 2, 3))
        (wiki / "pages" / f"Entry-{i}.md").write_text(
            f"---\nname: Entry {i}\ncategory: {category}\nvisibility: {'gm' if i % 4 == 0 else 'players'}\n"
            f"approvalStatus: approved\ntags: [court, district{i % 10}]\n"
            f"relationships: [{{type: knows, target: Entry-{(i+4) % n}}}]\n---\n"
            f"{links}\n" + f"At the docks, witness {i} met the council before sunrise. " * 12 +
            "\n:::gm\nPrivate draft\n:::\n", encoding="utf8")
    sessions = wiki / "sessions"
    sessions.mkdir(exist_ok=True)
    for i in range(n // 10):
        (sessions / f"night-{i}.md").write_text(
            f"---\ntitle: Night {i}\nstatus: played\nnpcs: [Entry-{i}]\n---\n" + "A meeting. " * 50)


def quantiles(times):
    return [sorted(times)[math.ceil(len(times) * p) - 1] for p in (.5, .95)]


def run(root, n, foundation=False, paced_seconds=90):
    print("fixture", n)
    db = root / "live.sqlite"
    password = secrets.token_hex()
    api = "/api/campaigns/1"
    page = api + "/pages/Entry-1"
    search = "/api/search?campaignId=1&q=district1"
    login = "operator@example.test" if foundation else "admin"
    campaigns = None
    if foundation:
        campaigns = root / "campaigns"
        campaigns.mkdir()
        with instance(root, db, campaigns) as (_, req):
            subprocess.run(["node", "scripts/operator.mjs", "bootstrap", login],
                           env=dict(PATH=os.environ["PATH"], HOME=str(root), CAMPAIGNREPO_DB=str(db)),
                           input=password.encode(), check=True)
            req("/api/auth/login", dict(login=login, password=password))
            created = req("/api/campaigns", dict(mode="local", name="City", gameType="Custom"))
            folder = campaigns / json.loads(created[1])["campaign"]["repo"]
        # External edits are only supported with the application stopped.
        seed(folder, n)
    with instance(root, db, campaigns) as (proc, req):
        if foundation:
            req("/api/auth/login", dict(login=login, password=password))
        else:
            req("/api/auth/login", dict(login="admin", password="admin"))
            req("/api/auth/change-password", dict(currentPassword="admin", newPassword=password))
            folder = root / "city"
            req("/api/campaigns", dict(mode="local", name="City", localPath=str(folder), gameType="Custom"))
            seed(folder, n)
        before = resources(proc)
        time.sleep(10)
        report(proc, before, "idle")
        before = resources(proc)
        ms, body = req(api + "/search-index", {})
        print("index_ms", ms, json.loads(body))
        assert json.loads(req(search)[1])["results"]
        assert json.loads(req(page)[1])["page"]["slug"] == "Entry-1"
        for name, path in [("page", page), ("search", search), ("html", "/campaigns/1/pages/Entry-1"),
                           ("sessions", api + "/sessions"), ("graph", api + "/graph")]:
            _, body = req(path)
            if name == "graph":
                print("knows", sum(e.get("relType") == "knows" for e in json.loads(body)["edges"]))
            print(name, "ms", quantiles([req(path)[0] for _ in range(20)]), "bytes", len(body))
        report(proc, before, "index_and_reads")
        before = resources(proc)
        with ThreadPoolExecutor(4) as pool:
            times = list(pool.map(lambda i: req((page, search)[i % 2])[0], range(80)))
        print("mixed_ms", quantiles(times))
        report(proc, before, "mixed")
        if n == 2500 and paced_seconds:
            before = resources(proc)
            times = []
            while clock() - before[0] < paced_seconds:
                times.append(req((page, search)[len(times) % 2])[0])
                time.sleep(.1)
            print("paced_ms", len(times), quantiles(times))
            report(proc, before, "paced")
        actors = [dict(_id=f"{i:016}", name=f"Visitor {i}", type="npc",
                       system=dict(description=dict(value="A stranger enters. " * 12))) for i in range(n // 5)]
        if foundation:
            begin = clock()
            for i in range(0, len(actors), 50):
                batch = dict(version=1, worldId="city", kind="Actor", documents=actors[i:i+50])
                path = api + "/imports/foundry"
                preview = json.loads(req(path, dict(batch, action="preview"))[1])
                applied = json.loads(req(path, dict(batch, action="apply", review=preview["review"]))[1])
                assert applied["applied"] and len(applied["items"]) == len(batch["documents"])
            print("reviewed_import_ms", round((clock() - begin) * 1000, 2))
        else:
            ms, body = req(api + "/imports/foundry-actors", dict(json=actors))
            assert json.loads(body)["created"] == len(actors)
            print("import_ms", ms)
        ms, archive = req(api + "/export")
        print("zip_ms", ms, "bytes", len(archive), resources(proc)[2])
        ms, bundle = req(api + "/export?format=json")
        print("json_ms", ms, "bytes", len(bundle), resources(proc)[2])
        before = resources(proc)
        time.sleep(5)
        report(proc, before, "post_load")
        print("live_db_bytes", sum(p.stat().st_size for p in root.glob("live.sqlite*")))
    restored = root / "recovered"
    recovered_root = None
    if foundation:
        recovered_root = restored
        restored = recovered_root / folder.name
    shutil.copytree(folder, restored)
    files = {str(f.relative_to(folder)): f for f in folder.rglob("*") if f.is_file()}
    assert all(f.read_bytes() == (restored / path).read_bytes() for path, f in files.items())
    expected = {path for path in files if path == "README.md" or path.startswith("wiki/")}
    print("outside_export", sorted(set(files) - expected))
    zip_ok = False
    try:
        with zipfile.ZipFile(io.BytesIO(archive)) as z:
            assert set(z.namelist()) == expected | {"campaignrepo-export-manifest.json"}
            assert all(z.read(path) == files[path].read_bytes() for path in expected)
        zip_ok = True
        print("ZIP verified")
    except zipfile.BadZipFile as error:
        print("ZIP FAILED", error)
        if shutil.which("unzip"):
            archive_path = root / "test.zip"
            archive_path.write_bytes(archive)
            test = subprocess.run(["unzip", "-t", archive_path], capture_output=True)
            print("unzip -t", test.returncode, test.stdout[:160])
    data = json.loads(bundle)["files"]
    assert {item["path"] for item in data} == expected
    for item in data:
        path = item["path"]
        raw = item["content"].encode() if item["encoding"] == "utf-8" else base64.b64decode(item["content"])
        assert raw == files[path].read_bytes()
    print("verified_files", len(files), "bytes", sum(f.stat().st_size for f in files.values()))
    backup = root / "copy.sqlite"
    with sqlite3.connect(db) as src, sqlite3.connect(backup) as dest:
        src.backup(dest)
        assert dest.execute("PRAGMA integrity_check").fetchall() == [("ok",)]
        assert not dest.execute("PRAGMA foreign_key_check").fetchall()
        dest.execute("UPDATE campaigns SET localPath=? WHERE id=1", (str(restored),))
    src.close()
    dest.close()
    with instance(root, backup, recovered_root) as (_, req):
        req("/api/auth/login", dict(login=login, password=password))
        count = json.loads(req(api + "/search-index", {})[1])["count"]
        assert count >= n + len(actors)
        assert json.loads(req(search)[1])["results"]
        assert "witness 1 " in json.loads(req(page)[1])["page"]["content"]
        print("restored", count)
    return zip_ok


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("Enable Python assertions for verification")
    parser = argparse.ArgumentParser()
    parser.add_argument("--foundation", action="store_true", help="Use operator bootstrap and reviewed Foundry batches")
    parser.add_argument("--sizes", nargs="+", type=int, choices=(50, 500, 2500), default=(50, 500, 2500))
    parser.add_argument("--paced-seconds", type=int, default=90)
    args = parser.parse_args()
    print("foundation", args.foundation, "paced_seconds", args.paced_seconds)
    passed = []
    for size in args.sizes:
        with tempfile.TemporaryDirectory() as path:
            passed.append(run(Path(path), size, args.foundation, args.paced_seconds))
    if not all(passed):
        raise SystemExit("ZIP verification failed, see individual results")
