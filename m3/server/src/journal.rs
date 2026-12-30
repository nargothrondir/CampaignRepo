// Scoped M4 drill. Caller authenticates and resolves publication inside BEGIN IMMEDIATE.
use anyhow::{Context, Result, ensure};
use rusqlite::{OptionalExtension, Transaction, params};
use serde_json::{Value, json};
use std::collections::{HashMap, HashSet};
use unicode_normalization::UnicodeNormalization;
use uuid::Uuid;

fn space(c: char) -> bool {
    c == '\u{feff}' || (c.is_whitespace() && c != '\u{85}')
}

fn tags(input: &Value) -> Result<Vec<String>> {
    let array = input.as_array().context("missing tags")?;
    ensure!(array.len() <= 8);
    let mut keys = HashSet::new();
    let mut tags = Vec::new();
    for value in array {
        let nfc: String = value.as_str().context("invalid tag")?.nfc().collect();
        let tag = nfc
            .trim_start_matches(|c| c == '#' || space(c))
            .split(space)
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join(" ");
        ensure!(
            (1..=32).contains(&tag.encode_utf16().count())
                && !tag.chars().any(|c| c == ',' || c < ' ')
                && keys.insert(tag.to_lowercase().nfc().collect::<String>()),
            "duplicate or invalid tag"
        );
        tags.push(tag);
    }
    Ok(tags)
}

fn coordinate(value: &Value) -> Result<i64> {
    let n = value.as_i64().context("missing coordinate")?;
    ensure!((-100000..=100000).contains(&n));
    Ok(n)
}

pub fn apply(
    db: &Transaction<'_>,
    campaign: i64,
    viewer: i64,
    ids: &HashMap<String, String>,
    cmd: &Value,
) -> Result<Value> {
    let actor: String = db.query_row(
        "SELECT u.name FROM campaign_memberships m JOIN users u ON m.userId=u.id
         WHERE m.campaignId=? AND u.id=? AND u.disabled=0 AND u.mustChangePassword=0
         AND m.role IN ('owner','gm','player')",
        (campaign, viewer),
        |r| r.get(0),
    )?;
    let actor = if actor.contains('@') {
        format!("#{viewer}")
    } else {
        String::from_utf16(&actor.encode_utf16().take(100).collect::<Vec<_>>())?
    };
    let fields = cmd.as_object().context("missing command")?;
    let retry = cmd["retryId"].as_str().context("missing retry ID")?;
    let uuid = Uuid::parse_str(retry)?;
    ensure!(
        uuid.get_version_num() == 4
            && uuid.get_variant() == uuid::Variant::RFC4122
            && uuid.to_string() == retry
    );
    let slug = cmd["source"].as_str().context("missing source")?;
    ensure!((1..=255).contains(&slug.encode_utf16().count()) && !slug.contains(['/', '\\', '\0']));
    let reverse: HashMap<_, _> = ids.iter().map(|(key, id)| (id.as_str(), key)).collect();
    ensure!(reverse.len() == ids.len());
    let source = reverse.get(slug).context("unpublished source")?;
    let at: String = db.query_row("SELECT strftime('%Y-%m-%dT%H:%M:%fZ','now')", [], |r| {
        r.get(0)
    })?;
    // Use the first 48 random bits, before the UUID version bits, to match JS revisions.
    let bytes = Uuid::new_v4().into_bytes();
    let revision = 1 + (u64::from_be_bytes(bytes[..8].try_into()?) >> 16) as i64;
    let mut receipt = json!({"revision":revision});
    let (id, action, snapshot) = if fields.contains_key("action") {
        ensure!(fields.len() == 6 && cmd["action"] == "move");
        let key = format!("layout:{source}");
        let last: Option<i64> = db
            .query_row(
                "SELECT revision FROM investigation_events WHERE campaignId=? AND entryId=?
             ORDER BY seq DESC LIMIT 1",
                (campaign, &key),
                |r| r.get(0),
            )
            .optional()?;
        // The fallback layout format has no retry ID. Reject stale moves, including
        // retries after a lost acknowledgement, before appending a second event.
        ensure!(
            cmd["revision"].as_i64() == Some(last.unwrap_or(0)),
            "revision conflict"
        );
        (
            key,
            if last.is_some() { "update" } else { "create" },
            json!({"x":coordinate(&cmd["x"])?,"y":coordinate(&cmd["y"])?,"updatedAt":at}),
        )
    } else {
        ensure!(
            fields.len() == 7
                && cmd["kind"] == "note"
                && cmd["audience"] == "author"
                && cmd["recipients"] == json!([]),
            "private notes only"
        );
        let text = cmd["text"]
            .as_str()
            .context("missing text")?
            .trim_matches(space);
        let tags = tags(&cmd["tags"])?;
        ensure!(text.encode_utf16().count() <= 2000 && (!text.is_empty() || !tags.is_empty()));
        // The note ID doubles as a durable retry key. Compare the first event
        // even after fallback changes or deletes the entry. Never replay a write.
        let prior = db
            .query_row(
                "SELECT action,actorId,revision,snapshot FROM investigation_events
             WHERE campaignId=? AND entryId=? ORDER BY seq LIMIT 1",
                (campaign, retry),
                |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, i64>(1)?,
                        r.get::<_, i64>(2)?,
                        r.get::<_, String>(3)?,
                    ))
                },
            )
            .optional()?;
        if let Some((action, author, original, raw)) = prior {
            let old: Value = serde_json::from_str(&raw)?;
            ensure!(
                action == "create"
                    && author == viewer
                    && old["source"] == **source
                    && old["kind"] == "note"
                    && old["audience"] == "author"
                    && old["recipients"] == json!([])
                    && old.get("target").is_none()
                    && old["text"] == text
                    && old["tags"] == json!(tags),
                "retry conflict"
            );
            return Ok(json!({"id":retry,"revision":original}));
        }
        receipt["id"] = json!(retry);
        (
            retry.to_owned(),
            "create",
            json!({
                "source":source,"kind":"note","text":text,"tags":tags,
                "audience":"author","recipients":[],"id":retry,"authorId":viewer,
                "author":actor,"updatedBy":actor,"updatedAt":at,"revision":revision
            }),
        )
    };
    db.execute(
        "INSERT INTO investigation_events(campaignId,originalCampaignId,entryId,revision,actorId,actor,action,snapshot)
         VALUES (?,?,?,?,?,?,?,?)",
        params![campaign,campaign,id,revision,viewer,actor,action,snapshot.to_string()])?;
    Ok(receipt)
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::{Connection, TransactionBehavior};

    fn connection() -> Connection {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch(
            "CREATE TABLE users(id,name,disabled,mustChangePassword);
            INSERT INTO users VALUES(3,'private@example.test',0,0);
            CREATE TABLE campaign_memberships(userId,campaignId,role);
            INSERT INTO campaign_memberships VALUES(3,1,'player');
            CREATE TABLE investigation_events(seq INTEGER PRIMARY KEY,campaignId,originalCampaignId,
                entryId,revision UNIQUE,actorId,actor,action,snapshot);",
        )
        .unwrap();
        db
    }

    #[test]
    fn private_note_retry_and_revocation() -> Result<()> {
        let mut db = connection();
        let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let ids = HashMap::from([("entity:one".to_owned(), "alias".to_owned())]);
        let mut cmd = json!({"retryId":Uuid::new_v4().to_string(),"source":"alias","kind":"note",
            "text":" Only me ","tags":["#  Мороз "],"audience":"author","recipients":[]});
        let first = apply(&tx, 1, 3, &ids, &cmd)?;
        assert_eq!(apply(&tx, 1, 3, &ids, &cmd)?, first);
        cmd["text"] = json!("Different");
        assert!(apply(&tx, 1, 3, &ids, &cmd).is_err());
        assert!(apply(&tx, 2, 3, &ids, &cmd).is_err());
        tx.execute("DELETE FROM campaign_memberships", [])?;
        cmd["text"] = json!("Only me");
        assert!(apply(&tx, 1, 3, &ids, &cmd).is_err());
        let (count, raw): (i64, String) = tx.query_row(
            "SELECT COUNT(*),snapshot FROM investigation_events",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        assert_eq!(count, 1);
        let note: Value = serde_json::from_str(&raw)?;
        assert_eq!(note["source"], "entity:one");
        assert_eq!(note["tags"], json!(["Мороз"]));
        assert_eq!(note["author"], "#3");
        assert!(tags(&json!(["É", "e\u{301}"])).is_err());
        Ok(())
    }

    #[test]
    fn stale_position_and_rollback() -> Result<()> {
        let mut db = connection();
        let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let ids = HashMap::from([("slug:one".to_owned(), "alias".to_owned())]);
        let mut cmd = json!({"action":"move","source":"alias","x":42,"y":-2,"revision":0,
            "retryId":Uuid::new_v4().to_string()});
        let first = apply(&tx, 1, 3, &ids, &cmd)?;
        assert!(apply(&tx, 1, 3, &ids, &cmd).is_err());
        cmd["revision"] = first["revision"].clone();
        cmd["x"] = json!(100001);
        assert!(apply(&tx, 1, 3, &ids, &cmd).is_err());
        cmd["x"] = json!(17);
        apply(&tx, 1, 3, &ids, &cmd)?;
        tx.rollback()?;
        assert_eq!(
            db.query_row("SELECT COUNT(*) FROM investigation_events", [], |r| r
                .get::<_, i64>(0))?,
            0
        );
        Ok(())
    }
}
