"""Restore a synthetic offline UX06 snapshot twice. No host ports or existing volumes."""
from contextlib import ExitStack, contextmanager
import json
from pathlib import Path
import re
import secrets
import subprocess
from time import monotonic

ROOT = Path(__file__).resolve().parents[1]
IMAGE = json.loads((ROOT/"docs/m0/runtime.json").read_text())["image"]
PASSWORD = secrets.token_hex(24)
CLI = (ROOT/"scripts/backup.mjs").read_text()
HTTP = (ROOT/"scripts/m1-http.cjs").read_text()


def run(*args, data=b""):
    result = subprocess.run(["docker", *args], input=data, capture_output=True, timeout=90)
    if result.returncode:
        # Never include stdin, synthetic credentials or session IDs in errors.
        raise RuntimeError(f"Docker {args[0]} failed ({result.returncode})")
    return result.stdout


def volumes(stack):
    mounts = []
    for name in ("data", "campaigns"):
        v = run("volume", "create").decode().strip()
        stack.callback(run, "volume", "rm", v)
        mounts += ["-v", v+":/app/"+name]
    return mounts


@contextmanager
def container(mounts, server=False):
    cmd = [] if server else ["sleep", "infinity"]
    cid = run("run", "--pull=never", "-d", "--network=none", "--init", "--read-only",
              "--cap-drop=ALL", "--security-opt=no-new-privileges",
              "--tmpfs", "/tmp:rw,nosuid,nodev,noexec,mode=1777",
              "--tmpfs", "/app/.next/cache:uid=1000,gid=1000,mode=0700",
              "-e", "APP_URL=http://127.0.0.1:3000", "-e", "CAMPAIGNREPO_MCP=1", *mounts, IMAGE, *cmd).decode().strip()
    try:
        def call(*args, data=b""):
            return run("exec", "-i", cid, *args, data=data)
        if server:
            call("node", "-", data=b"""
            (async()=>{for(let i=0;i<150;i++){
              const r=await fetch(process.env.APP_URL+'/api/health/ready').catch(()=>null);
              if(r?.ok)return;
              await new Promise(r=>setTimeout(r,200));
            }process.exit(1)})()
            """)
        yield call
        run("stop", "-t", "30", cid)
    finally:
        run("rm", "-f", cid)


def http(call, stale=None):
    args = dict(password=PASSWORD, seed=stale is None, stale=stale)
    probe = HTTP + "\nexercise(" + json.dumps(args) + ").then(r=>console.log(JSON.stringify(r)));"
    result = json.loads(call("node", "-", data=probe.encode()))
    if not re.fullmatch("[a-f0-9]{64}", result["digest"]):
        raise RuntimeError("Missing board digest")
    return result


def elapsed(t):
    return round(1000*(monotonic()-t))


def exercise(stack):
    source = volumes(stack)
    with container(source, server=True) as api:
        api("node", "scripts/operator.mjs", "bootstrap", "owner@example.test", data=PASSWORD.encode())
        expected = http(api)
        stale = expected["stale"]
        if not stale.get("cookie") or not stale.get("token"):
            raise RuntimeError("Missing original credentials")
    with container(source) as offline:
        offline("age-keygen", "-o", "/tmp/id")
        key = offline("cat", "/tmp/id")
        recipient = offline("age-keygen", "-y", "/tmp/id").decode().strip()
        t = monotonic()
        # Produce a legacy M0 archive, read it with the branch CLI in the same runtime.
        offline("node", "scripts/backup.mjs", "backup", recipient, "/tmp/snapshot.age")
        backup = elapsed(t)
        archive = offline("cat", "/tmp/snapshot.age")
        size = offline("du", "-sk", "/app/data", "/app/campaigns").decode()
    result = dict(backup_ms=backup, encrypted_bytes=len(archive),
                  source_KiB=[int(x.split()[0]) for x in size.splitlines()], copies=[])
    for _ in range(2):
        target = volumes(stack)
        with container(target) as offline:
            for name, payload in [("id",key), ("snapshot.age",archive)]:
                offline("sh", "-ec", "umask 077; cat >/tmp/"+name, data=payload)
            times = {}
            for action in ("verify-backup", "restore"):
                t = monotonic()
                offline("node", "--input-type=module", "-", action, "/tmp/id",
                        "/tmp/snapshot.age", data=CLI.encode())
                times[action+"_ms"] = elapsed(t)
            offline("node", "-", data=b"""
            const db=require("better-sqlite3")(process.env.CAMPAIGNREPO_DB,{readonly:true});
            const assert=require("node:assert/strict");
            assert.equal(db.prepare("SELECT count(*) n FROM sessions").get().n,0);
            assert.equal(db.pragma("integrity_check",{simple:true}),"ok");
            assert.deepEqual(db.pragma("foreign_key_check"),[]);
            assert.equal(db.prepare("SELECT count(*) n FROM investigation_events").get().n,3);
            """)
            times["restored_KiB"] = [int(x.split()[0]) for x in
                offline("du","-sk","/app/data","/app/campaigns").decode().splitlines()]
        for step in ("boot","restart"):
            t = monotonic()
            with container(target, server=True) as api:
                times[step+"_ready_ms"] = elapsed(t)
                if http(api, stale)["digest"] != expected["digest"]:
                    raise RuntimeError("Board projection mismatch")
        result["copies"].append(times)
    return result


if __name__ == "__main__":
    with ExitStack() as stack:
        evidence = exercise(stack)
    print(json.dumps(evidence, indent=2))
