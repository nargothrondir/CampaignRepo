// M5 local fixtures only. A committed v2 operation is recoverable by lib/local-write.ts.
use anyhow::{Context, Result, ensure};
use campaignrepo_reader::publication;
use regex::Regex;
use rusqlite::{Connection, Transaction, TransactionBehavior, params};
use serde_json::{Value, json};
use sha1::{Digest, Sha1};
use sha2::Sha256;
use std::{
    fs::{self, File, OpenOptions},
    io::{ErrorKind, Write},
    os::unix::fs::{DirBuilderExt, MetadataExt, OpenOptionsExt},
    path::Path,
};
use unicode_normalization::UnicodeNormalization;
use uuid::Uuid;

pub fn slugify(value: &str) -> String {
    let mut out = String::new();
    let mut gap = false;
    for c in value.nfc() {
        if c == '\'' || c == '"' {
            continue;
        }
        if c.is_alphanumeric() {
            if gap && !out.is_empty() {
                out.push('-')
            }
            out.push(c);
            gap = false;
        } else {
            gap = true
        }
    }
    let mut slug: String = out.chars().take(90).collect();
    while slug.len() > 210 {
        slug.pop();
    }
    slug.trim_end_matches('-').to_owned()
}
pub fn sha(data: &[u8]) -> String {
    format!("{:x}", Sha1::digest(data))
}

fn read(path: &Path, max: u64) -> Result<Option<Vec<u8>>> {
    match path.symlink_metadata() {
        Ok(m) => ensure!(m.is_file() && m.nlink() == 1),
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e.into()),
    }
    Ok(Some(publication::file(path, max)?))
}

struct Change {
    path: String,
    content: String,
    expected: Option<String>,
}
impl Change {
    fn serialize(&self) -> Result<String> {
        // Keep JSON.stringify property order for the pinned request hash.
        Ok(format!(
            r#"{{"path":{},"content":{},"expectedSha":{}}}"#,
            serde_json::to_string(&self.path)?,
            serde_json::to_string(&self.content)?,
            serde_json::to_string(&self.expected)?
        ))
    }
    fn apply(&self, dir: &Path, key: &str) -> Result<()> {
        let path = dir.join(&self.path);
        let parent = path.parent().context("directory")?;
        ensure!(parent.canonicalize()? == parent);
        let temp = parent.join(format!(".campaignrepo-tmp-{key}"));
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(&temp)?;
        file.write_all(self.content.as_bytes())?;
        file.sync_all()?;
        ensure!(read(&path, 4 << 20)?.map(|data| sha(&data)) == self.expected);
        fs::rename(&temp, &path)?;
        File::open(parent)?.sync_all()?;
        Ok(())
    }
}

fn manifest(
    dir: &Path,
    page: &str,
    slug: &str,
    fm: &Value,
    text: &str,
    now: String,
) -> Result<Change> {
    let folder = dir.join(".campaignrepo");
    if !folder.try_exists()? {
        fs::DirBuilder::new().mode(0o700).create(&folder)?;
        File::open(dir)?.sync_all()?;
    }
    ensure!(folder.canonicalize()? == folder && folder.is_dir());
    let path = ".campaignrepo/index.json";
    let raw = read(&dir.join(path), 4 << 20)?;
    let mut doc: Value = match &raw {
        Some(bytes) => serde_json::from_slice(bytes)?,
        None => json!({"schemaVersion":1,"pages":[]}),
    };
    ensure!(doc["schemaVersion"] == 1);
    doc["generatedAt"] = json!(now);
    let pages = doc["pages"].as_array_mut().context("manifest")?;
    let kind = fm["type"]
        .as_str()
        .filter(|s| !s.is_empty())
        .or_else(|| fm["category"].as_str())
        .context("category")?;
    let mut kind = slugify(kind);
    if kind.is_empty() {
        kind = "page".into()
    }
    let mut id = format!("{kind}-{slug}");
    for old in pages.iter() {
        ensure!(old["path"].as_str().context("path")?.to_lowercase() != page.to_lowercase());
        if old["id"].as_str().context("id")?.to_lowercase() == id.to_lowercase() {
            id.push('-');
            id.push_str(&format!("{:x}", Sha256::digest(page.as_bytes()))[..12]);
        }
    }
    ensure!(!pages.iter().any(|p| {
        p["id"]
            .as_str()
            .is_some_and(|old| old.to_lowercase() == id.to_lowercase())
    }));
    let links = Regex::new(r"\[\[([^\]|]+)(?:\|([^\]]+))?\]\]")?;
    let targets: Vec<_> = links
        .captures_iter(text)
        .map(|c| {
            let name = slugify(&c[1]);
            format!(
                "unresolved:{}",
                if name.is_empty() { "link" } else { &name }
            )
        })
        .collect();
    // Never publish link hints from an unparsed conditional block.
    let public = if text.contains(":::") {
        vec![]
    } else {
        targets.clone()
    };
    let mut entry = json!({"id":id,"path":page,"title":fm["name"],"type":fm["category"],"links":targets,"playerLinks":public});
    for k in [
        "tags",
        "aliases",
        "summary",
        "visibility",
        "approvalStatus",
        "keyLinks",
        "parent",
        "cover",
        "coverDisplay",
    ] {
        if let Some(v) = fm.get(k) {
            entry[k] = v.clone()
        }
    }
    pages.push(entry);
    let content = serde_json::to_string_pretty(&doc)? + "\n";
    ensure!(content.len() <= 4 << 20);
    Ok(Change {
        path: path.to_owned(),
        content,
        expected: raw.map(|bytes| sha(&bytes)),
    })
}

fn error(status: u16, msg: &str) -> (u16, Value) {
    (status, json!({"error":msg}))
}
pub fn save(
    tx: Transaction<'_>,
    campaign: i64,
    dir: &Path,
    slug: &str,
    body: &Value,
    create: bool,
    db: &Connection,
) -> Result<(u16, Value)> {
    ensure!(!tx.is_autocommit() && dir.canonicalize()? == dir);
    if !publication::safe(slug) || slug.contains("..") || slug.len() > 240 {
        return Ok(error(400, "Invalid slug"));
    }
    if tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM write_operations WHERE campaignId=?1 AND state!='applied'
 UNION ALL SELECT 1 FROM campaign_page_cache WHERE campaignId=?1 AND dirty=1
 UNION ALL SELECT 1 FROM page_conflicts WHERE campaignId=?1)",
        [campaign],
        |r| r.get::<_, bool>(0),
    )? {
        return Ok(error(409, "Resolve pending writes first"));
    }
    let path = format!("wiki/pages/{slug}.md");
    let parent = dir.join("wiki/pages");
    ensure!(parent.canonicalize()? == parent);
    let current = read(&dir.join(&path), 256 << 10)?;
    let expected = current.as_ref().map(|bytes| sha(bytes));
    let Some(text) = body["body"].as_str() else {
        return Ok(error(400, "Content required"));
    };
    let Some(input) = body["frontmatter"].as_object() else {
        return Ok(error(400, "Invalid front matter"));
    };
    if !create && body["sha"].as_str().is_none() {
        return Ok(error(400, "Revision required"));
    }
    if create {
        for entry in fs::read_dir(&parent)?.take(273) {
            if entry?.file_name().to_string_lossy().to_lowercase()
                == format!("{slug}.md").to_lowercase()
            {
                return Ok(error(409, "A page with this ID already exists"));
            }
        }
    }
    if create != current.is_none() || expected.as_deref() != body["sha"].as_str() {
        return Ok(error(
            409,
            "File revision changed. Reload and compare before saving.",
        ));
    }
    let mut fm = if let Some(bytes) = current {
        let (header, _) = std::str::from_utf8(&bytes)?
            .strip_prefix("---\n")
            .context("header")?
            .split_once("\n---\n")
            .context("header")?;
        let fields: serde_yaml_ng::Value = serde_yaml_ng::from_str(header)?;
        let converted = serde_json::to_value(&fields)?;
        ensure!(
            converted.is_object()
                && serde_yaml_ng::from_str::<serde_yaml_ng::Value>(&serde_json::to_string(
                    &converted
                )?)? == fields
        );
        if fields["playerName"].as_str().is_some_and(|s| !s.is_empty())
            && !input.contains_key("playerName")
        {
            return Ok(error(409, "Confirm player identity before saving"));
        }
        converted
    } else {
        json!({"entityId":Uuid::new_v4().to_string(),"visibility":"gm","approvalStatus":"approved","type":input.get("category"),"summary":"","tags":[],"aliases":[],"keyLinks":[]})
    };
    for (key, value) in input {
        if !matches!(key.as_str(), "playerId" | "entityId") {
            fm[key] = value.clone()
        }
    }
    if !["name", "category"]
        .iter()
        .all(|k| fm[*k].as_str().is_some_and(|s| !s.trim().is_empty()))
        || !matches!(fm["visibility"].as_str(), Some("players" | "gm"))
        || !matches!(
            fm["approvalStatus"].as_str(),
            Some("approved" | "unapproved" | "rejected")
        )
        || fm
            .get("hidePortraitFromPlayers")
            .is_some_and(|v| !v.is_boolean())
        || fm
            .get("playerDescription")
            .is_some_and(|v| v.as_str().is_none_or(|s| s.encode_utf16().count() > 2000))
        || fm.get("playerName").is_some_and(|v| {
            v.as_str().is_none_or(|s| {
                s.contains(['\r', '\n', '[', ']', '|']) || s.encode_utf16().count() > 180
            })
        })
        || ["tags", "aliases", "keyLinks"].iter().any(|k| {
            fm.get(*k)
                .is_some_and(|v| v.as_array().is_none_or(|a| !a.iter().all(Value::is_string)))
        })
    {
        return Ok(error(400, "Invalid page fields"));
    }
    if let Some(alias) = fm["playerName"].as_str().map(str::trim).map(String::from) {
        if !alias.is_empty() && fm["playerId"].is_null() {
            fm["playerId"] = json!(format!("person-{}", Uuid::new_v4()))
        }
        fm["playerName"] = json!(alias);
    }
    if create || input.contains_key("visibility") {
        fm["knownToPlayers"] = json!(fm["visibility"] == "players")
    }
    let header = serde_json::to_string(&fm)?;
    ensure!(serde_yaml_ng::from_str::<Value>(&header)? == fm);
    let content = format!("---\n{header}\n---\n\n{}", text.trim_start());
    if content.len() > 256 << 10 {
        return Ok(error(413, "Page too large"));
    }
    if publication::load_candidate(dir, campaign, Some((slug, &content))).is_err() {
        return Ok(error(
            422,
            "Cannot project this campaign safely. Check markup and size.",
        ));
    }
    let revision = sha(content.as_bytes());
    let mut changes = vec![Change {
        path,
        content,
        expected,
    }];
    if create {
        let now = tx.query_row("SELECT strftime('%Y-%m-%dT%H:%M:%fZ','now')", [], |r| {
            r.get(0)
        })?;
        changes.push(manifest(dir, &changes[0].path, slug, &fm, text, now)?);
    }
    let total: usize = changes.iter().map(|c| c.content.len()).sum();
    if let Some(limit) = std::env::var_os("CAMPAIGNREPO_MAX_WRITE_BYTES") {
        let max = limit.to_str().context("limit")?.parse::<usize>()?;
        if max > 0 && total > max {
            return Ok(error(413, "Write exceeds configured limit"));
        }
    }
    // The disposable writer has no free-space probe. Refuse a configured reserve.
    ensure!(std::env::var_os("CAMPAIGNREPO_MIN_FREE_BYTES").is_none());
    let payload = format!(
        "[{}]",
        changes
            .iter()
            .map(Change::serialize)
            .collect::<Result<Vec<_>>>()?
            .join(",")
    );
    let hash = format!("{:x}", Sha256::digest(payload.as_bytes()));
    let key = Uuid::new_v4().to_string();
    ensure!(
        !dir.parent()
            .and_then(Path::parent)
            .context("fixture")?
            .join("clone.sqlite.maintenance")
            .try_exists()?
    );
    tx.execute("INSERT INTO write_operations(campaignId,operationId,requestHash,state,payload) VALUES (?,?,?,'pending',?)",params![campaign,key,hash,payload])?;
    tx.commit()?;
    // The durable pending row blocks all other page writers and readers until ack.
    for change in changes {
        change.apply(dir, &key)?;
        #[cfg(debug_assertions)]
        if create
            && std::env::var("M52_INTERRUPT_AFTER_PAGE").as_deref() == Ok(slug)
            && change.path.starts_with("wiki/pages/")
        {
            // Debug-only fixture checkpoint between page rename and manifest replacement.
            std::process::exit(86);
        }
    }
    let ack = Transaction::new_unchecked(db, TransactionBehavior::Immediate)?;
    ensure!(ack.execute("UPDATE write_operations SET state='applied',payload=NULL WHERE campaignId=? AND operationId=? AND state='pending'",(campaign,key))?==1);
    ack.execute(
        "DELETE FROM campaign_page_cache WHERE campaignId=? AND slug=? AND dirty=0",
        (campaign, slug),
    )?;
    ack.execute(
        "UPDATE campaign_page_cache_state SET refreshedAt=NULL WHERE campaignId=?",
        [campaign],
    )?;
    ack.execute("INSERT INTO pending_jobs(campaignId,kind,dueAt,revision) VALUES (?,'rebuild',CAST(unixepoch('subsec')*1000 AS INTEGER)+15000,1)
                ON CONFLICT(campaignId,kind) DO UPDATE SET revision=revision+1,dueAt=excluded.dueAt",[campaign])?;
    ack.commit()?;
    Ok((200, json!({"ok":true,"slug":slug,"sha":revision})))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn slug_limits_and_normalization() {
        assert_eq!(slugify("  E\u{301} 'и'  Тень "), "É-и-Тень");
        assert_eq!(slugify(&"世".repeat(100)).len(), 210);
        assert_eq!(slugify(" --/-- "), "");
    }
    #[test]
    fn journal_field_order() -> Result<()> {
        let change = Change {
            path: "wiki/pages/W.md".into(),
            content: "x".into(),
            expected: None,
        };
        assert_eq!(
            change.serialize()?,
            r#"{"path":"wiki/pages/W.md","content":"x","expectedSha":null}"#
        );
        Ok(())
    }
}

#[cfg(test)]
mod projection_tests {
    use super::*;

    #[test]
    fn reveal_keeps_public_address_and_rejects_unsafe_files() -> Result<()> {
        let base = std::env::temp_dir().join(format!("m52-test-{}", Uuid::new_v4()));
        fs::DirBuilder::new().mode(0o700).create(&base)?;
        let pages = base.join("wiki/pages");
        fs::create_dir_all(&pages)?;
        fs::create_dir(base.join("wiki/media"))?;
        fs::write(base.join("wiki/media/media.json"), "{}")?;
        let id = format!("person-{}", Uuid::new_v4());
        let target = pages.join("secret-slug.md");
        fs::write(
            &target,
            format!(
                "---\nname: Revealed\ncategory: npc\nvisibility: players\napprovalStatus: approved\nplayerId: {id}\n---\n"
            ),
        )?;
        fs::write(
            pages.join(format!(".campaignrepo-tmp-{}", Uuid::new_v4())),
            "uncommitted",
        )?;
        let source = "---\nname: Witness\ncategory: location\nvisibility: players\napprovalStatus: approved\n---\n[[secret-slug|Old label]]";
        let snapshot = publication::load_candidate(&base, 1, Some(("witness", source)))?;
        let view = serde_json::to_string(&snapshot.pages)?;
        assert!(view.contains(&format!("[[{id}|Revealed]]")));
        assert!(
            !view.contains("secret-slug")
                && !view.contains("Old label")
                && !view.contains("uncommitted")
        );
        fs::hard_link(&target, base.join("outside"))?;
        assert!(publication::load_candidate(&base, 1, None).is_err());
        fs::remove_dir_all(base)?;
        Ok(())
    }
}
