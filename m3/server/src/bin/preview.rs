// Disposable OCI entrypoint. Never accept an operator database, directory or password.
use anyhow::{Result, ensure};
use rusqlite::Connection;
use std::{
    fs,
    io::{self, Read, Write},
    net::{Shutdown, TcpStream},
    os::unix::{
        fs::{DirBuilderExt, OpenOptionsExt},
        process::CommandExt,
    },
    path::Path,
    process::Command,
};
use uuid::Uuid;

const DIR: &str = "/tmp/campaignrepo-m5-preview";

fn copy_tree(src: &Path, dst: &Path) -> Result<()> {
    fs::DirBuilder::new().mode(0o700).create(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let path = dst.join(entry.file_name());
        if entry.file_type()?.is_dir() {
            copy_tree(&entry.path(), &path)?;
        } else {
            ensure!(entry.file_type()?.is_file());
            fs::write(path, fs::read(entry.path())?)?;
        }
    }
    Ok(())
}

// A socket activator can forward bytes through docker exec with networking disabled.
// No host/Origin rewriting, arbitrary destinations or credential injection.
fn connect() -> Result<()> {
    let mut socket = TcpStream::connect("127.0.0.4:3703")?;
    let mut input = socket.try_clone()?;
    std::thread::spawn(move || {
        let _ = io::copy(&mut io::stdin().lock(), &mut input);
        let _ = input.shutdown(Shutdown::Write);
    });
    // HTTP bodies can end without a newline on a persistent connection.
    let mut out = io::stdout().lock();
    let mut block = [0; 16384];
    loop {
        let n = socket.read(&mut block)?;
        if n == 0 {
            break;
        }
        out.write_all(&block[..n])?;
        out.flush()?;
    }
    Ok(())
}

fn main() -> Result<()> {
    let args: Vec<_> = std::env::args().skip(1).collect();
    if args == ["credentials"] {
        let file = Path::new(DIR).join("demo.txt");
        let text = fs::read_to_string(file)?;
        ensure!(text.lines().count() == 2);
        std::net::TcpStream::connect("127.0.0.4:3703")?;
        print!("{text}");
        return Ok(());
    }
    if args == ["connect"] {
        return connect();
    }
    ensure!(args.is_empty() && std::env::var_os("CAMPAIGNREPO_READ_ONLY").is_none());
    let dir = Path::new(DIR);
    ensure!(
        fs::read_to_string("/proc/self/mountinfo")?
            .lines()
            .any(|l| l.split_whitespace().nth(4) == Some("/tmp") && l.contains(" - tmpfs ")),
        "mount a private tmpfs on /tmp"
    );
    copy_tree(Path::new("/app/seed"), dir)?;
    let nonce = Uuid::new_v4().to_string();
    fs::write(dir.join(".disposable"), &nonce)?;
    let db_path = dir.join("clone.sqlite");
    let db = Connection::open(&db_path)?;
    let mut credentials = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o600)
        .open(dir.join("demo.txt"))?;
    for login in ["gm", "player"] {
        let password = Uuid::new_v4().simple().to_string();
        ensure!(
            db.execute(
                "UPDATE users SET passwordHash=? WHERE name=? AND passwordHash='!'",
                rusqlite::params![bcrypt::hash(&password, 12)?, login]
            )? == 1
        );
        writeln!(credentials, "{login} {password}")?;
    }
    drop(db);
    drop(credentials);
    Err(Command::new("/app/campaignrepo-reader")
        .env_clear()
        .envs(std::env::vars_os().filter(|(key, _)| key == "M5_PREVIEW_ORIGIN"))
        .env("CAMPAIGNREPO_DB", db_path)
        .env("CAMPAIGNREPO_ROOT", dir.join("campaigns"))
        .env("M3_SYNTHETIC", "1")
        .env("M5_SYNTHETIC", nonce)
        .env("M5_PACKS", "/app/packs.json")
        .env("M3_DIST", "/app/dist")
        .env("M5_PREVIEW", "1")
        .exec()
        .into())
}
