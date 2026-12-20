"""Restore reachable Git history twice from an encrypted synthetic offline bundle."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
import time


def run(directory, *args, data=None):
    # Exclude inherited Git settings, remote credentials and worktree overrides.
    env = dict(PATH=os.environ["PATH"], HOME=str(directory), GIT_CONFIG_NOSYSTEM="1",
               GIT_CONFIG_GLOBAL=os.devnull, GIT_ALLOW_PROTOCOL="file",
               GIT_TERMINAL_PROMPT="0", LC_ALL="C")
    proc = subprocess.run(args, cwd=directory, env=env, input=data,
                          capture_output=True, timeout=30)
    if proc.returncode:
        raise RuntimeError(f"{args[0]} {args[1]} failed ({proc.returncode})")
    return proc.stdout


def git(directory, *args):
    return run(directory, "git", "-c", "core.hooksPath=/dev/null",
               "-c", "user.name=M1", "-c", "user.email=m1@example.test", *args)


def heads(repo):
    return git(repo, "symbolic-ref", "HEAD"), git(repo, "show-ref", "--dereference")


def verify_heads(repo, expected):
    if heads(repo) != expected:
        raise ValueError("Reconcile changed references before reopening writes")


def inventory(repo):
    git(repo, "fsck", "--strict", "--full")
    objects = sorted(git(repo, "rev-list", "--all", "--objects", "--no-object-names").splitlines())
    files = {}
    for commit in git(repo, "rev-list", "--all").decode().splitlines():
        for entry in git(repo, "ls-tree", "-rz", commit).split(b"\0"):
            if not entry:
                continue
            meta, name = entry.split(b"\t", 1)
            mode, kind, oid = meta.split()
            blob = git(repo, "cat-file", "blob", oid.decode())
            files[commit, name] = mode, kind, hashlib.sha256(blob).digest()
    return objects, files


def seed(root):
    src = root / "work"
    remote = root / "private.git"
    git(root, "init", "-b", "main", src)
    git(root, "init", "--bare", "-b", "main", remote)
    wiki = src / "wiki"
    wiki.mkdir()
    (wiki / "Москва.md").write_bytes("---\nextra: 1\n---\nХроника\n".encode())
    (wiki / "media.bin").write_bytes(bytes(range(256)) * 512)
    (src / ".campaignrepo").mkdir()
    (src / ".campaignrepo/index.json").write_bytes(b'{"format":1}\n')
    git(src, "add", ".")
    git(src, "commit", "-m", "Initial campaign")
    git(src, "tag", "-a", "before", "-m", "Checkpoint")
    git(src, "switch", "-c", "gm")
    (wiki / "private.md").write_bytes(b"GM-only fixture")
    git(src, "add", ".")
    git(src, "commit", "-m", "Private branch")
    git(src, "switch", "main")
    git(src, "rm", "wiki/media.bin")
    git(src, "commit", "-m", "Remove binary from main")
    git(src, "push", remote, "main", "gm", "refs/tags/before")
    verify_heads(remote, heads(src))
    return src, remote


def exercise(root):
    src, remote = seed(root)
    key = root / "identity" / "key"
    key.parent.mkdir(mode=0o700)
    run(root, "age-keygen", "-o", key)
    recipient = run(root, "age-keygen", "-y", key).decode().strip()
    archive = root / "backup" / "history.age"
    archive.parent.mkdir(mode=0o700)
    start = time.monotonic()
    expected = heads(remote)
    original = inventory(remote)
    bundle = git(remote, "bundle", "create", "-", "--all")
    run(root, "age", "-r", recipient, "-o", archive, data=bundle)
    verify_heads(remote, expected)
    backup_ms = round(1000 * (time.monotonic() - start))

    # A remote advance must block resumption. Never reset the remote.
    git(src, "commit", "--allow-empty", "-m", "Later change")
    git(src, "push", remote, "main")
    advanced = heads(remote)
    try:
        verify_heads(remote, expected)
    except ValueError:
        pass
    else:
        raise RuntimeError("Head drift accepted")

    restores = []
    sizes = []
    for name in ("first", "second"):
        start = time.monotonic()
        target = root / name
        target.mkdir(mode=0o700)
        copy = target / "restored.git"
        plain = target / "snapshot.bundle"
        run(target, "age", "-d", "-i", key, "-o", plain, archive)
        git(target, "clone", "--mirror", plain, copy)
        plain.unlink()
        verify_heads(copy, expected)
        if inventory(copy) != original:
            raise RuntimeError("Object or file mismatch")
        verify_heads(remote, advanced)
        restores.append(round(1000 * (time.monotonic() - start)))
        sizes.append(sum(p.stat().st_size for p in copy.rglob("*") if p.is_file()))

    return dict(backup_ms=backup_ms, restore_verify_ms=restores,
                encrypted_bytes=archive.stat().st_size, bundle_bytes=len(bundle),
                restored_file_bytes=sizes, objects=len(original[0]),
                historical_paths=len(original[1]), head_drift_rejected=True)


if __name__ == "__main__":
    os.umask(0o077)
    with tempfile.TemporaryDirectory(prefix="cr-m1-git-") as tmp:
        print(json.dumps(exercise(Path(tmp))))
