// Single-writer offline experiment on a private clone. No HTTP mutation routes.
#[path = "../journal.rs"]
mod journal;
use anyhow::{Context, Result, ensure};
use campaignrepo_reader::{board, publication};
use rusqlite::{
    Connection, OpenFlags, OptionalExtension, Transaction, TransactionBehavior, params,
};
use serde_json::{Value, json};
use sha1::{Digest, Sha1};
use sha2::Sha256;
use std::{
    env,
    fs::{self, File, OpenOptions},
    io::{self, Read, Write},
    os::unix::fs::{MetadataExt, OpenOptionsExt},
    path::Path,
};
use uuid::Uuid;

fn checkpoint(name: &str) {
    if env::var("M4_STOP").as_deref() == Ok(name) {
        println!("checkpoint {name}");
        io::stdout().flush().unwrap();
        loop {
            std::thread::park()
        }
    }
}
fn retry(cmd: &Value) -> Result<&str> {
    let key = cmd["retryId"].as_str().context("retry ID")?;
    let uuid = Uuid::parse_str(key)?;
    ensure!(uuid.get_version_num() == 4 && uuid.to_string() == key);
    Ok(key)
}
fn prior(tx: &Transaction<'_>, campaign: i64, key: &str) -> Result<Option<String>> {
    Ok(tx.query_row("SELECT requestHash FROM write_operations WHERE campaignId=? AND operationId=? AND state='applied'",(campaign,key),|r|r.get(0)).optional()?)
}
fn revoke(tx: &Transaction<'_>, campaign: i64, viewer: i64, cmd: &Value) -> Result<Value> {
    let key = retry(cmd)?;
    let target = cmd["userId"].as_i64().context("target")?;
    let expected = cmd["membershipId"].as_i64().context("membership")?;
    ensure!(viewer != target);
    let hash = format!(
        "{:x}",
        Sha256::digest(format!("revoke:{campaign}:{viewer}:{target}:{expected}"))
    );
    let current: Option<(i64, String)> = tx
        .query_row(
            "SELECT id,role FROM campaign_memberships WHERE campaignId=? AND userId=?",
            (campaign, target),
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    if let Some(saved) = prior(tx, campaign, key)? {
        ensure!(saved == hash && current.is_none());
        return Ok(json!({"revoked":true}));
    }
    ensure!(current == Some((expected, "player".to_owned())));
    for table in [
        "api_tokens",
        "notifications",
        "page_watches",
        "campaign_memberships",
    ] {
        tx.execute(
            &format!("DELETE FROM {table} WHERE campaignId=? AND userId=?"),
            (campaign, target),
        )?;
    }
    tx.execute("UPDATE campaign_invites SET revokedAt=CURRENT_TIMESTAMP WHERE campaignId=? AND createdBy=?",(campaign,target))?;
    tx.execute("INSERT INTO write_operations(campaignId,operationId,requestHash,state) VALUES (?,?,?,'applied')",(campaign,key,hash))?;
    Ok(json!({"revoked":true}))
}
fn sha(data: &[u8]) -> String {
    format!("{:x}", Sha1::digest(data))
}

// The fallback hashes JSON.stringify([{path,content,expectedSha}]) in insertion order.
fn payload(path: &str, content: &str, base: &str) -> Result<(String, String)> {
    let data = format!(
        r#"[{{"path":{},"content":{},"expectedSha":{}}}]"#,
        serde_json::to_string(path)?,
        serde_json::to_string(content)?,
        serde_json::to_string(base)?
    );
    let hash = format!("{:x}", Sha256::digest(data.as_bytes()));
    Ok((data, hash))
}
fn portrait(
    tx: Transaction<'_>,
    campaign: i64,
    base: &Path,
    actor: &str,
    cmd: &Value,
) -> Result<(Value, bool)> {
    let key = retry(cmd)?;
    let slug = cmd["slug"].as_str().context("page")?;
    ensure!(publication::safe(slug));
    let expected = cmd["sha"].as_str().context("revision")?;
    let relative = format!("wiki/pages/{slug}.md");
    let path = base.join(&relative);
    let bytes = publication::file(&path, 256 << 10)?;
    let raw = std::str::from_utf8(&bytes)?;
    let (fields, body) = raw
        .strip_prefix("---\n")
        .context("header")?
        .split_once("\n---\n")
        .context("page")?;
    let mut fm: serde_yaml_ng::Value = serde_yaml_ng::from_str(fields)?;
    ensure!(fm.is_mapping() && fm["cover"].is_string());
    fm["hidePortraitFromPlayers"] = true.into();
    fm["lastEditedBy"] = actor.into();
    let header = serde_json::to_string(&fm)?;
    ensure!(serde_yaml_ng::from_str::<serde_yaml_ng::Value>(&header)? == fm);
    let next = format!("---\n{header}\n---\n{body}");
    ensure!(next.len() <= 256 << 10);
    let (data, hash) = payload(&relative, &next, expected)?;
    let result = json!({"sha":sha(next.as_bytes())});
    if let Some(saved) = prior(&tx, campaign, key)? {
        ensure!(saved == hash && raw == next);
        return Ok((result, false));
    }
    ensure!(sha(&bytes) == expected);
    tx.execute("INSERT INTO write_operations(campaignId,operationId,requestHash,state,payload) VALUES (?,?,?,'pending',?)",params![campaign,key,hash,data])?;
    tx.commit()?;
    checkpoint("intent");
    let parent = path.parent().unwrap();
    let temp = parent.join(format!(".campaignrepo-tmp-{key}"));
    let mut file = OpenOptions::new()
        .create_new(true)
        .write(true)
        .mode(0o600)
        .open(&temp)?;
    file.write_all(next.as_bytes())?;
    file.sync_all()?;
    ensure!(publication::file(&path, 256 << 10)? == bytes);
    fs::rename(temp, &path)?;
    File::open(parent)?.sync_all()?;
    checkpoint("rename");
    Ok((result, true))
}
fn run() -> Result<Value> {
    let dir = env::current_dir()?;
    ensure!(
        dir.parent() == Some(Path::new("/tmp"))
            && dir
                .file_name()
                .unwrap()
                .to_string_lossy()
                .starts_with("campaignrepo-m4-")
    );
    ensure!(env::var_os("CAMPAIGNREPO_READ_ONLY").is_none());
    let db_path = dir.join("clone.sqlite");
    let metadata = db_path.symlink_metadata()?;
    ensure!(
        metadata.is_file()
            && metadata.nlink() == 1
            && !dir.join("clone.sqlite.maintenance").try_exists()?
    );
    let mut input = vec![];
    io::stdin().take(32769).read_to_end(&mut input)?;
    ensure!(input.len() <= 32768);
    let req: Value = serde_json::from_slice(&input)?;
    let nonce = req["fixture"].as_str().context("disposable fixture")?;
    ensure!(
        Uuid::parse_str(nonce)?.get_version_num() == 4
            && publication::file(&dir.join(".disposable"), 36)? == nonce.as_bytes()
    );
    let root = dir.join("campaigns");
    let mut db = Connection::open_with_flags(
        db_path,
        OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )?;
    db.execute_batch(
        "PRAGMA foreign_keys=ON; PRAGMA synchronous=FULL; PRAGMA trusted_schema=OFF;",
    )?;
    ensure!(db.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))? == 2);
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let campaign = req["campaign"].as_i64().context("campaign")?;
    let (viewer,actor,role,repo,local):(i64,String,String,String,String)=tx.query_row(
        "SELECT u.id,u.name,m.role,c.repo,c.localPath FROM sessions s
         JOIN users u ON u.id=s.userId JOIN campaign_memberships m ON m.userId=u.id
         JOIN campaigns c ON m.campaignId=c.id
         WHERE c.id=? AND s.token=? AND s.expiresAt>CURRENT_TIMESTAMP AND u.disabled=0
         AND u.mustChangePassword=0 AND c.storageBackend='local' AND m.role IN ('player','gm','owner')",
        (campaign,req["session"].as_str()),|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?,r.get(4)?)))?;
    ensure!(req["viewer"] == viewer && Uuid::parse_str(&repo)?.get_version_num() == 4);
    let base = root.join(&repo);
    ensure!(base == Path::new(&local) && base.canonicalize()? == base);
    let blocked: bool = tx.query_row(
        "SELECT EXISTS(
        SELECT 1 FROM write_operations WHERE campaignId=?1 AND state!='applied'
        UNION ALL SELECT 1 FROM campaign_page_cache WHERE campaignId=?1 AND dirty=1
        UNION ALL SELECT 1 FROM page_conflicts WHERE campaignId=?1
    ) OR (SELECT count(*) FROM campaigns WHERE repo=?2 AND storageBackend='local')!=1",
        (campaign, &repo),
        |r| r.get(0),
    )?;
    ensure!(!blocked);
    let cmd = &req["command"];
    let response = match req["op"].as_str() {
        Some("revoke") if role != "player" => revoke(&tx, campaign, viewer, cmd)?,
        Some("hide") if role != "player" => {
            let (result, fresh) = portrait(tx, campaign, &base, &actor, cmd)?;
            if !fresh {
                return Ok(result);
            }
            let ack = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
            ensure!(ack.execute("UPDATE write_operations SET state='applied',payload=NULL WHERE campaignId=? AND operationId=? AND state='pending'",(campaign,retry(cmd)?))?==1);
            ack.execute(
                "DELETE FROM campaign_page_cache WHERE campaignId=? AND slug=? AND dirty=0",
                (campaign, cmd["slug"].as_str()),
            )?;
            ack.execute(
                "UPDATE campaign_page_cache_state SET refreshedAt=NULL WHERE campaignId=?",
                [campaign],
            )?;
            ack.execute("INSERT INTO pending_jobs(campaignId,kind,dueAt,revision) VALUES (?,'rebuild',CAST(unixepoch('subsec')*1000 AS INTEGER)+15000,1)
                ON CONFLICT(campaignId,kind) DO UPDATE SET revision=revision+1,dueAt=excluded.dueAt",[campaign])?;
            ack.commit()?;
            checkpoint("commit");
            return Ok(result);
        }
        Some("board") => journal::apply(
            &tx,
            campaign,
            viewer,
            &publication::load(&root, &repo, campaign)?.ids,
            cmd,
        )?,
        Some("inspect") => {
            let projection = publication::load(&root, &repo, campaign)?;
            let mut view =
                board::read(&tx, campaign, viewer, &projection.ids).map_err(anyhow::Error::msg)?;
            view["nodes"] = json!(projection.nodes);
            view
        }
        _ => anyhow::bail!("unsupported"),
    };
    checkpoint("transaction");
    tx.commit()?;
    checkpoint("commit");
    Ok(response)
}
fn main() {
    match run() {
        Ok(receipt) => println!("{receipt}"),
        Err(_) => {
            eprintln!("M4 command refused");
            std::process::exit(1)
        }
    }
}
