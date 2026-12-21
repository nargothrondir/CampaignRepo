// Disposable M4 single-page worker. The parent controls an isolated Git ref
// and supplies the exact page parsed by the pinned Markdown implementation.
use anyhow::{Context, Result, ensure};
use rusqlite::{Connection, OpenFlags, OptionalExtension, TransactionBehavior, params};
use serde_json::{Value, json};
use std::io::{self, Write};
use std::os::unix::fs::MetadataExt;

fn receive() -> Result<Value> {
    let mut line = String::new();
    io::stdin().read_line(&mut line)?;
    Ok(serde_json::from_str(&line)?)
}

fn rpc(request: Value) -> Result<Value> {
    println!("{request}");
    io::stdout().flush()?;
    receive()
}

fn main() -> Result<()> {
    let dir = std::env::current_dir()?;
    ensure!(
        dir.parent() == Some(std::env::temp_dir().as_path())
            && dir
                .file_name()
                .unwrap()
                .to_string_lossy()
                .starts_with("m4-git-")
    );
    let config = receive()?;
    let nonce = config["nonce"].as_str().context("fixture")?;
    ensure!(nonce.len() == 36 && std::fs::read_to_string("fixture")? == nonce);
    let path = dir.join("local.db");
    ensure!(path.canonicalize()? == path && path.metadata()?.nlink() == 1);
    let mut db = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_WRITE)?;
    db.execute_batch(
        "PRAGMA foreign_keys=ON; PRAGMA synchronous=FULL; PRAGMA trusted_schema=OFF;",
    )?;
    ensure!(db.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))? == 2);
    ensure!(
        db.query_row(
            "SELECT count(*) FROM campaigns WHERE id=1 AND name=? AND repo='m4'",
            [nonce],
            |r| r.get::<_, i64>(0)
        )? == 1
    );

    if config["stage"] == "new" {
        let page = &config["page"];
        let base = page["sha"].as_str().context("base")?;
        ensure!(page["slug"] == "npc" && page["raw"].is_string());
        let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
        tx.execute("INSERT INTO campaign_page_cache(campaignId,slug,sha,pageJson,dirty,lastSyncedSha,editRevision)
            VALUES (1,'npc',?1,?2,1,?1,1)",params![base,page.to_string()])?;
        tx.execute(
            "INSERT INTO pending_jobs(campaignId,kind,dueAt,revision) VALUES(1,'sync',0,1)",
            [],
        )?;
        tx.commit()?;
    }
    let job = db
        .query_row(
            "SELECT revision FROM pending_jobs WHERE campaignId=1 AND kind='sync'",
            [],
            |r| r.get::<_, i64>(0),
        )
        .optional()?;
    let pending = db
        .query_row(
            "SELECT editRevision,lastSyncedSha,pageJson FROM campaign_page_cache
        WHERE campaignId=1 AND slug='npc' AND dirty=1",
            [],
            |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                ))
            },
        )
        .optional()?;
    if let Some((revision, base, serialized)) = pending {
        let mut page: Value = serde_json::from_str(&serialized)?;
        ensure!(page["slug"] == "npc");
        let raw = page["raw"].as_str().context("working copy")?.to_owned();
        let mut remote = rpc(json!({"get":true}))?;
        if remote["offline"] == true {
            db.execute("UPDATE campaign_page_cache SET lastSyncError='Could not verify synchronization. Pending edits retained.'
                WHERE campaignId=1 AND slug='npc' AND dirty=1 AND editRevision=?",[revision])?;
            rpc(json!({"phase":"local"}))?;
            return Ok(());
        }
        if remote["text"] != raw && remote["sha"] != base {
            let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
            ensure!(tx.execute("INSERT INTO page_conflicts(campaignId,slug,baseSha,localRaw,remoteText,remoteSha,editRevision)
              SELECT campaignId,slug,lastSyncedSha,?1,?2,?3,editRevision FROM campaign_page_cache
              WHERE campaignId=1 AND slug='npc' AND dirty=1 AND editRevision=?4
              ON CONFLICT(campaignId,slug) DO UPDATE SET baseSha=excluded.baseSha,localRaw=excluded.localRaw,
              remoteText=excluded.remoteText,remoteSha=excluded.remoteSha,editRevision=excluded.editRevision",
              params![raw,remote["text"].as_str(),remote["sha"].as_str(),revision])?==1);
            tx.commit()?;
        } else {
            if remote["text"] != raw {
                ensure!(db.query_row("SELECT EXISTS(SELECT 1 FROM campaign_page_cache WHERE campaignId=1 AND slug='npc' AND dirty=1 AND editRevision=?)",[revision],|r|r.get::<_,bool>(0))?);
                rpc(json!({"put":raw,"base":base}))?;
                remote = rpc(json!({"get":true}))?;
            }
            ensure!(remote["text"] == raw);
            let sha = remote["sha"].as_str().context("remote revision")?;
            page["sha"] = json!(sha);
            let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
            ensure!(tx.execute("UPDATE campaign_page_cache SET dirty=0,sha=?1,lastSyncedSha=?1,pageJson=?2,
               lastSyncError=NULL,updatedAt=CURRENT_TIMESTAMP WHERE campaignId=1 AND slug='npc' AND dirty=1 AND editRevision=?3",
                params![sha,page.to_string(),revision])?==1);
            tx.execute(
                "DELETE FROM page_conflicts WHERE campaignId=1 AND slug='npc'",
                [],
            )?;
            tx.commit()?;
            rpc(json!({"phase":"ack"}))?;
        }
    }
    db.execute(
        "DELETE FROM pending_jobs WHERE campaignId=1 AND kind='sync' AND revision=?",
        [job],
    )?;
    Ok(())
}
