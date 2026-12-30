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
    content: Option<String>,
    expected: Option<String>,
}
impl Change {
    fn serialize(&self) -> Result<String> {
        if self.content.is_none() {
            ensure!(self.expected.is_some());
            return Ok(format!(
                r#"{{"path":{},"delete":true,"expectedSha":{}}}"#,
                serde_json::to_string(&self.path)?,
                serde_json::to_string(&self.expected)?
            ));
        }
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
        let Some(content) = &self.content else {
            ensure!(
                self.expected.is_some()
                    && read(&path, 256 << 10)?.map(|d| sha(&d)) == self.expected
            );
            fs::remove_file(&path)?;
            File::open(parent)?.sync_all()?;
            return Ok(());
        };
        let temp = parent.join(format!(".campaignrepo-tmp-{key}"));
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(&temp)?;
        file.write_all(content.as_bytes())?;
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
        content: Some(content),
        expected: raw.map(|bytes| sha(&bytes)),
    })
}

fn error(status: u16, msg: &str) -> (u16, Value) {
    (status, json!({"error":msg}))
}
#[allow(clippy::too_many_arguments)]
pub fn save(
    tx: Transaction<'_>,
    campaign: i64,
    dir: &Path,
    slug: &str,
    body: &Value,
    create: bool,
    db: &Connection,
    viewer: i64,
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
    let mut fm = if let Some(bytes) = &current {
        let (header, _) = std::str::from_utf8(bytes)?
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
    if let Some(bytes) = &current
        && fm["hidePortraitFromPlayers"] == true
        && releases_grant(dir, bytes, publication::hidden_portrait(&fm, text)?)?
    {
        return Ok(error(409, "Revoke the previous portrait grant first"));
    }
    if fm["visibility"] == "players" && content.contains(":::") {
        let mut stmt=tx.prepare("SELECT DISTINCT groups FROM campaign_memberships WHERE campaignId=? AND groups!='[]' LIMIT 33")?;
        for (index, raw) in stmt
            .query_map([campaign], |r| r.get::<_, String>(0))?
            .enumerate()
        {
            ensure!(index < 32);
            let groups: Vec<String> = serde_json::from_str(&raw?)?;
            if publication::validate_audience(dir, campaign, slug, &content, &groups).is_err() {
                return Ok(error(422, "Unsupported group markup"));
            }
        }
    }
    let revision = sha(content.as_bytes());
    let mut changes = vec![Change {
        path,
        content: Some(content),
        expected,
    }];
    if create {
        let now = tx.query_row("SELECT strftime('%Y-%m-%dT%H:%M:%fZ','now')", [], |r| {
            r.get(0)
        })?;
        changes.push(manifest(dir, &changes[0].path, slug, &fm, text, now)?);
    }
    let edit = (!create).then_some((viewer, &fm, text));
    persist(
        tx,
        db,
        campaign,
        dir,
        Some(slug),
        changes,
        edit,
        json!({"ok":true,"slug":slug,"sha":revision}),
    )
}

pub fn watch(
    tx: &Transaction<'_>,
    campaign: i64,
    dir: &Path,
    slug: &str,
    method: &str,
    viewer: i64,
) -> Result<(u16, Value)> {
    if !publication::safe(slug)
        || slug.len() > 240
        || read(&dir.join(format!("wiki/pages/{slug}.md")), 256 << 10)?.is_none()
    {
        return Ok(error(404, "Not found"));
    }
    let args = (campaign, slug, viewer);
    let active = tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM page_watches WHERE campaignId=? AND slug=? AND userId=?)",
        args,
        |r| r.get::<_, bool>(0),
    )?;
    let watching = match method {
        "GET" => active,
        "POST" if !active => {
            tx.execute(
                "INSERT INTO page_watches(campaignId,slug,userId) VALUES(?,?,?)",
                args,
            )?;
            true
        }
        "POST" | "DELETE" => {
            tx.execute(
                "DELETE FROM page_watches WHERE campaignId=? AND slug=? AND userId=?",
                args,
            )?;
            false
        }
        _ => return Ok(error(405, "Method not allowed")),
    };
    Ok((200, json!({"watching":watching})))
}

fn prune_manifest(doc: &mut Value, path: &str, slug: &str) -> Result<bool> {
    ensure!(doc["schemaVersion"] == 1);
    let pages = doc["pages"].as_array_mut().context("manifest pages")?;
    let mut removed = None;
    for page in pages.iter() {
        if page["path"] == path {
            ensure!(removed.is_none());
            removed = Some(page["id"].as_str().context("manifest id")?.to_lowercase());
        }
    }
    let Some(id) = removed else { return Ok(false) };
    pages.retain(|page| page["path"] != path);
    let label = slugify(slug);
    let marker = format!(
        "unresolved:{}",
        if label.is_empty() { "link" } else { &label }
    );
    for page in pages {
        ensure!(page["id"].as_str().context("manifest id")?.to_lowercase() != id);
        for field in ["links", "playerLinks"] {
            if let Some(links) = page.get_mut(field) {
                for value in links.as_array_mut().context("manifest links")? {
                    if value.as_str().context("manifest target")?.to_lowercase() == id {
                        *value = json!(marker);
                    }
                }
            }
        }
    }
    Ok(true)
}

fn releases_grant(dir: &Path, bytes: &[u8], next: Option<String>) -> Result<bool> {
    let (header, text) = std::str::from_utf8(bytes)?
        .strip_prefix("---\n")
        .context("header")?
        .split_once("\n---\n")
        .context("body")?;
    let fm: Value = serde_yaml_ng::from_str(header)?;
    ensure!(
        fm.get("hidePortraitFromPlayers")
            .is_none_or(Value::is_boolean)
    );
    let Some(old) = publication::hidden_portrait(&fm, text)? else {
        return Ok(false);
    };
    if next.as_ref() == Some(&old) {
        return Ok(false);
    }
    let grants: Value = serde_json::from_slice(&publication::file(
        &dir.join("wiki/media/media.json"),
        65536,
    )?)?;
    Ok(grants[format!("wiki/media/{old}")]["playerVisible"] == true)
}

pub fn delete(
    tx: Transaction<'_>,
    campaign: i64,
    dir: &Path,
    slug: &str,
    body: &Value,
    db: &Connection,
) -> Result<(u16, Value)> {
    ensure!(!tx.is_autocommit() && dir.canonicalize()? == dir);
    if !publication::safe(slug) || slug.len() > 240 || slug.contains("..") {
        return Ok(error(400, "Invalid slug"));
    }
    let Some(expected) = body["sha"].as_str().filter(|s| !s.is_empty()) else {
        return Ok(error(428, "Revision required"));
    };
    let page = format!("wiki/pages/{slug}.md");
    let Some(bytes) = read(&dir.join(&page), 256 << 10)? else {
        return Ok((200, json!({"ok":true,"alreadyMissing":true})));
    };
    if sha(&bytes) != expected {
        return Ok(error(409, "Revision changed"));
    }
    if releases_grant(dir, &bytes, None)? {
        return Ok(error(409, "Revoke the portrait grant before deletion"));
    }
    let mut changes = vec![Change {
        path: page.clone(),
        content: None,
        expected: Some(expected.to_owned()),
    }];
    for path in [".campaignrepo/index.json", "wiki/search/index.json"] {
        let Some(data) = read(&dir.join(path), 4 << 20)? else {
            continue;
        };
        let mut doc: Value = serde_json::from_slice(&data)?;
        if path.starts_with(".campaignrepo/") {
            if !prune_manifest(&mut doc, &page, slug)? {
                continue;
            }
            doc["generatedAt"] = json!(tx.query_row(
                "SELECT strftime('%Y-%m-%dT%H:%M:%fZ','now')",
                [],
                |r| r.get::<_, String>(0)
            )?);
        } else {
            let list = doc.as_array_mut().context("search index")?;
            let n = list.len();
            list.retain(|item| item["slug"] != slug || item["category"] == "media");
            if n == list.len() {
                continue;
            }
        }
        let content = serde_json::to_string_pretty(&doc)? + "\n";
        ensure!(content.len() <= 4 << 20);
        changes.push(Change {
            path: path.into(),
            content: Some(content),
            expected: Some(sha(&data)),
        });
    }
    // The pinned recovery writer applies files and invalidates page caches only.
    // Persist these removals in the same transaction as the delete intent.
    tx.execute(
        "DELETE FROM page_watches WHERE campaignId=? AND slug=?",
        (campaign, slug),
    )?;
    tx.execute(
        "DELETE FROM search_index WHERE campaignId=? AND slug=? AND category IS NOT 'media'",
        (campaign, slug),
    )?;
    persist(
        tx,
        db,
        campaign,
        dir,
        Some(slug),
        changes,
        None,
        json!({"ok":true}),
    )
}

fn notify(
    tx: &Transaction<'_>,
    campaign: i64,
    slug: &str,
    viewer: i64,
    fm: &Value,
    text: &str,
) -> Result<()> {
    let actor = fm["lastEditedBy"].as_str().context("actor")?;
    let title = fm["name"].as_str().context("name")?;
    let world = tx.query_row("SELECT name FROM campaigns WHERE id=?", [campaign], |r| {
        r.get::<_, String>(0)
    })?;
    let link = format!("/campaigns/{campaign}/pages/{slug}");
    let mut query=tx.prepare("SELECT u.id,u.email,u.name,EXISTS(SELECT 1 FROM page_watches w WHERE w.userId=u.id AND w.campaignId=m.campaignId AND w.slug=?)
      FROM users u JOIN campaign_memberships m ON m.userId=u.id
      WHERE m.campaignId=? AND m.role IN ('owner','gm') AND u.id!=? AND u.disabled=0 AND u.mustChangePassword=0")?;
    let mut rows = query.query((slug, campaign, viewer))?;
    let handles = Regex::new(r"@([A-Za-z0-9][A-Za-z0-9._-]*)")?
        .captures_iter(text)
        .map(|m| m[1].to_lowercase())
        .collect::<std::collections::HashSet<_>>();
    let names = handles
        .iter()
        .map(|s| s.replace('_', ""))
        .collect::<std::collections::HashSet<_>>();
    while let Some(row) = rows.next()? {
        let id: i64 = row.get(0)?;
        let email = row.get::<_, String>(1)?.to_lowercase();
        let name = row.get::<_, String>(2)?.to_lowercase();
        let send = |kind: &str, prefix: &str, msg: String| -> Result<()> {
            tx.execute("INSERT INTO notifications(userId,campaignId,type,title,body,link) VALUES (?,?,?,?,?,?)",params![id,campaign,kind,format!("{prefix}: {title}"),msg,link])?;
            Ok(())
        };
        if fm["approvalStatus"] == "unapproved" && fm["visibility"] == "players" {
            send(
                "review_request",
                "Review requested",
                format!("{actor} submitted \"{title}\" for review in {world}."),
            )?;
        }
        if fm["assignee"]
            .as_str()
            .is_some_and(|s| s.to_lowercase() == email)
        {
            send(
                "assignment",
                "Assigned",
                format!("{actor} assigned you to \"{title}\" in {world}."),
            )?;
        }
        if row.get::<_, bool>(3)? {
            send(
                "page_changed",
                "Page updated",
                format!("{actor} updated \"{title}\" in {world}."),
            )?;
        }
        if handles.contains(email.split('@').next().unwrap_or_default())
            || handles.contains(name.split(' ').next().unwrap_or_default())
            || names.contains(&name.split_whitespace().collect::<String>())
        {
            send(
                "mention",
                "Mentioned in",
                format!("{actor} mentioned you in \"{title}\" in {world}."),
            )?;
        }
    }
    Ok(())
}

// The route selects a fixed configuration file or a validated template path.
// None is an insert precondition, never permission to overwrite an existing file.
pub fn settings(
    tx: Transaction<'_>,
    db: &Connection,
    cid: i64,
    dir: &Path,
    relative: &str,
    content: String,
    expected: Option<String>,
) -> Result<(u16, Value)> {
    ensure!(!tx.is_autocommit() && dir.canonicalize()? == dir);
    ensure!(relative.split('/').all(|p| !matches!(p, "" | "." | "..")
        && !p.starts_with(".campaignrepo-tmp-")
        && !p.contains(['\\', '\0'])));
    ensure!(!relative.starts_with("wiki/pages/"));
    let limit = if relative.starts_with("wiki/templates/") {
        256 << 10
    } else {
        4 << 20
    };
    if content.len() > limit {
        return Ok(error(413, "File too large"));
    }
    let path = dir.join(relative);
    let mut current = dir.to_path_buf();
    for part in Path::new(relative).parent().context("folder")?.iter() {
        let child = current.join(part);
        if !child.try_exists()? {
            if expected.is_some() {
                return Ok(error(409, "Revision changed"));
            }
            fs::DirBuilder::new().mode(0o700).create(&child)?;
            File::open(&current)?.sync_all()?;
        }
        ensure!(child.canonicalize()? == child && child.is_dir());
        current = child;
    }
    if read(&path, limit as u64)?.map(|data| sha(&data)) != expected {
        return Ok(error(409, "Revision changed"));
    }
    let revision = sha(content.as_bytes());
    let change = Change {
        path: relative.to_owned(),
        content: Some(content),
        expected,
    };
    persist(
        tx,
        db,
        cid,
        dir,
        None,
        vec![change],
        None,
        json!({"ok":true,"sha":revision}),
    )
}

#[allow(clippy::too_many_arguments)]
fn persist(
    tx: Transaction<'_>,
    db: &Connection,
    campaign: i64,
    dir: &Path,
    page: Option<&str>,
    changes: Vec<Change>,
    edit: Option<(i64, &Value, &str)>,
    response: Value,
) -> Result<(u16, Value)> {
    let total: usize = changes
        .iter()
        .filter_map(|c| c.content.as_ref())
        .map(String::len)
        .sum();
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
        if let Some(slug) = page
            && edit.is_none()
            && std::env::var("M52_INTERRUPT_AFTER_PAGE").as_deref() == Ok(slug)
            && change.path.starts_with("wiki/pages/")
        {
            // Debug-only fixture checkpoint between page rename and manifest replacement.
            std::process::exit(86);
        }
    }
    let ack = Transaction::new_unchecked(db, TransactionBehavior::Immediate)?;
    ensure!(ack.execute("UPDATE write_operations SET state='applied',payload=NULL WHERE campaignId=? AND operationId=? AND state='pending'",(campaign,key))?==1);
    if let Some(slug) = page {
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
        if let Some((actor, fm, text)) = edit {
            notify(&ack, campaign, slug, actor, fm, text)?;
        }
    }
    ack.commit()?;
    Ok((200, response))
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
            content: Some("x".into()),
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
    fn inline_portrait_blocks_live_grant_and_removal() -> Result<()> {
        let base = std::env::temp_dir().join(format!("m52-test-{}", Uuid::new_v4()));
        fs::DirBuilder::new().mode(0o700).create(&base)?;
        fs::create_dir_all(base.join("wiki/pages"))?;
        let media = base.join("wiki/media");
        fs::create_dir(&media)?;
        fs::write(media.join("a.png"), b"bytes")?;
        fs::write(
            media.join("media.json"),
            json!({"wiki/media/a.png":{"playerVisible":true,"publishedSha":sha(b"bytes")}})
                .to_string(),
        )?;
        let source = "---\nname: Witness\ncategory: npc\nvisibility: players\napprovalStatus: approved\nhidePortraitFromPlayers: true\n---\n![alt](wiki/media/%61.png)";
        let snapshot = publication::load_candidate(&base, 1, Some(("witness", source)))?;
        assert_eq!(snapshot.pages.len(), 1);
        assert!(
            !snapshot.pages[0]["content"]
                .as_str()
                .unwrap()
                .contains(".png")
        );
        assert_eq!(snapshot.media(&["a.png"], true).status(), 404);
        assert_eq!(snapshot.media(&["a.png"], false).status(), 200);
        assert!(releases_grant(&base, source.as_bytes(), None)?);
        fs::remove_dir_all(base)?;
        Ok(())
    }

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

#[cfg(test)]
mod lifecycle_tests {
    use super::*;
    #[test]
    fn settings_preserve_revision_and_leave_page_cache_alone() -> Result<()> {
        let base = std::env::temp_dir().join(format!("m52-settings-{}", Uuid::new_v4()));
        let dir = base.join("campaigns/test");
        fs::DirBuilder::new()
            .recursive(true)
            .mode(0o700)
            .create(&dir)?;
        let db = Connection::open_in_memory()?;
        db.execute_batch("CREATE TABLE write_operations(campaignId INTEGER,operationId TEXT,requestHash TEXT,state TEXT,payload TEXT)")?;
        let write = |content: &str, expected: Option<String>| {
            settings(
                Transaction::new_unchecked(&db, TransactionBehavior::Immediate)?,
                &db,
                1,
                &dir,
                "wiki/campaign.yaml",
                content.into(),
                expected,
            )
        };
        let (code, response) = write("old", None)?;
        assert_eq!(code, 200);
        assert_eq!(response["sha"], sha(b"old"));
        assert_eq!(write("duplicate", None)?.0, 409);
        assert_eq!(write("stale", Some(sha(b"other")))?.0, 409);
        assert_eq!(fs::read(dir.join("wiki/campaign.yaml"))?, b"old");
        assert_eq!(write("new", Some(sha(b"old")))?.0, 200);
        assert_eq!(fs::read(dir.join("wiki/campaign.yaml"))?, b"new");
        assert_eq!(
            db.query_row(
                "SELECT COUNT(*) FROM write_operations WHERE state='applied' AND payload IS NULL",
                [],
                |r| r.get::<_, i64>(0)
            )?,
            2
        );
        fs::remove_dir_all(base)?;
        Ok(())
    }

    #[test]
    fn delete_order_and_link_integrity() -> Result<()> {
        let change = Change {
            path: "wiki/pages/W.md".into(),
            content: None,
            expected: Some("sha".into()),
        };
        assert_eq!(
            change.serialize()?,
            r#"{"path":"wiki/pages/W.md","delete":true,"expectedSha":"sha"}"#
        );
        let mut doc = json!({"schemaVersion":1,"pages":[
            {"id":"npc-W","path":"wiki/pages/W.md","links":[]},
            {"id":"place","path":"wiki/pages/place.md","links":["npc-w","place"],"playerLinks":["npc-W"],"extra":42}
        ]});
        assert!(prune_manifest(&mut doc, &change.path, "W")?);
        assert!(!prune_manifest(&mut doc, &change.path, "W")?);
        assert_eq!(
            doc["pages"],
            json!([{"id":"place","path":"wiki/pages/place.md","links":["unresolved:W","place"],"playerLinks":["unresolved:W"],"extra":42}])
        );
        Ok(())
    }

    #[test]
    fn only_active_managers_receive_page_metadata() -> Result<()> {
        let mut db = Connection::open_in_memory()?;
        let tx = db.transaction()?;
        tx.execute_batch("CREATE TABLE campaigns(id INTEGER,name TEXT);
        INSERT INTO campaigns VALUES(1,'World');
        CREATE TABLE campaign_memberships(campaignId INTEGER,userId INTEGER,role TEXT);
        INSERT INTO campaign_memberships VALUES(1,1,'owner'),(1,2,'gm'),(1,3,'player'),(1,4,'gm'),(2,5,'owner');
        CREATE TABLE users(id INTEGER,name TEXT,email TEXT,disabled INTEGER,mustChangePassword INTEGER);
        INSERT INTO users VALUES(1,'Self','owner@test',0,0),(2,'Alice','member@test',0,0),(3,'Player','player@test',0,0),(4,'Staff','staff@test',1,0),(5,'Other','other@test',0,0);
        CREATE TABLE notifications(userId INTEGER,campaignId INTEGER,type TEXT,title TEXT,body TEXT,link TEXT);
        CREATE TABLE page_watches(campaignId INTEGER,userId INTEGER,slug TEXT);
        INSERT INTO page_watches VALUES(1,1,'hidden'),(1,2,'hidden'),(1,3,'hidden'),(1,4,'hidden'),(1,5,'hidden');")?;
        notify(
            &tx,
            1,
            "hidden",
            1,
            &json!({"lastEditedBy":"Self","name":"Hidden","assignee":"player@test","visibility":"players","approvalStatus":"unapproved"}),
            "@Alice @Alice @Self @Player @Staff @Other",
        )?;
        let mut query = tx.prepare("SELECT userId,type FROM notifications ORDER BY type")?;
        let events = query
            .query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        assert_eq!(
            events,
            vec![
                (2, "mention".to_string()),
                (2, "page_changed".to_string()),
                (2, "review_request".to_string())
            ]
        );
        Ok(())
    }
}
