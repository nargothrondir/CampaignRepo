//! Read the existing v2 board journal inside the caller's authenticated read transaction.
use rusqlite::{Connection, Row};
use serde_json::{Value, json};
use std::collections::{HashMap, HashSet};

struct View<'a> {
    viewer: i64,
    manager: bool,
    // Durable playerBoardKey -> currently published slug.
    ids: &'a HashMap<String, String>,
}

impl View<'_> {
    fn project(&self, key: &str, row: &Row<'_>) -> Result<Option<Value>, String> {
        let snapshot: String = row.get(5).map_err(|_| "missing snapshot")?;
        let mut entry: Value = serde_json::from_str(&snapshot).map_err(|_| "invalid snapshot")?;
        let revision: i64 = row.get(1).map_err(|_| "invalid revision")?;
        let actor: String = row.get(3).map_err(|_| "invalid actor")?;
        let actor_id: i64 = row.get(4).map_err(|_| "invalid actor")?;
        let mut event =
            json!({"id": revision, "actor": actor, "actorId": actor_id, "at":entry["updatedAt"]});

        if let Some(source) = key.strip_prefix("layout:") {
            let Some(slug) = self.ids.get(source) else {
                return Ok(None);
            };
            event["action"] = json!("move");
            event["entry"] = json!({"source":slug, "x":entry["x"], "y":entry["y"]});
        } else {
            let action: String = row.get(2).map_err(|_| "invalid action")?;
            for field in ["source", "target"] {
                if field == "target" && entry.get(field).is_none() {
                    continue;
                }
                let Some(slug) = entry[field].as_str().and_then(|id| self.ids.get(id)) else {
                    return Ok(None);
                };
                entry[field] = json!(slug);
            }
            if !self.manager && entry["authorId"] != self.viewer {
                let selected = entry["audience"] == "selected"
                    && entry["recipients"]
                        .as_array()
                        .is_some_and(|ids| ids.iter().any(|id| *id == self.viewer));
                if action == "delete" || (entry["audience"] != "all" && !selected) {
                    return Ok(None);
                }
                entry["recipients"] = json!([]);
            }
            entry["updatedBy"] = json!(actor);
            event["entryId"] = entry["id"].clone();
            event["action"] = json!(action);
            event["entry"] = entry;
        }
        Ok(Some(event))
    }
}

pub fn read(
    db: &Connection,
    campaign: i64,
    viewer: i64,
    ids: &HashMap<String, String>,
) -> Result<Value, String> {
    if ids.values().collect::<HashSet<_>>().len() != ids.len() {
        return Err("ambiguous reference".into());
    }
    let mut members = Vec::new();
    let mut manager = None;
    let mut query = db
        .prepare(
            "SELECT u.id, u.name, m.role FROM campaign_memberships m JOIN users u ON u.id=m.userId
         WHERE m.campaignId=? AND u.disabled=0 AND m.role IN ('owner','gm','player')
         ORDER BY u.name, u.id",
        )
        .map_err(|_| "members unavailable")?;
    let rows = query
        .query_map([campaign], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
            ))
        })
        .map_err(|_| "members unavailable")?;
    for row in rows {
        let (id, name, role) = row.map_err(|_| "invalid member")?;
        if id == viewer {
            manager = Some(role != "player");
        }
        if role == "player" {
            let display = if name.contains('@') {
                format!("#{id}")
            } else {
                // The reference truncates in UTF-16 code units. Reject split surrogates.
                String::from_utf16(&name.encode_utf16().take(100).collect::<Vec<_>>())
                    .map_err(|_| "invalid display name")?
            };
            members.push(json!({"id":id, "name":display}));
        }
    }
    let view = View {
        viewer,
        manager: manager.ok_or("no membership")?,
        ids,
    };
    let mut entries = Vec::new();
    let mut positions = Vec::new();
    let mut history = Vec::new();
    let mut readable = HashMap::new();
    let mut query = db
        .prepare(
            "SELECT entryId, revision, action, actor, actorId, snapshot FROM investigation_events
         WHERE campaignId=? ORDER BY seq DESC",
        )
        .map_err(|_| "board unavailable")?;
    let mut rows = query.query([campaign]).map_err(|_| "board unavailable")?;
    while let Some(row) = rows.next().map_err(|_| "board unavailable")? {
        let key: String = row.get(0).map_err(|_| "invalid entry")?;
        // The first row for each key is the live audience gate. Earlier snapshots
        // must independently pass their own checks before counting toward the cap.
        let current = match readable.get(&key) {
            Some(false) => continue,
            Some(true) if history.len() == 100 => continue,
            Some(true) => false,
            None => true,
        };
        let event = view.project(&key, row)?;
        if current {
            readable.insert(key, event.is_some());
        }
        let Some(event) = event else { continue };
        if current {
            if event["action"] == "move" {
                let mut position = event["entry"].clone();
                position["revision"] = event["id"].clone();
                positions.push(position);
            } else if event["action"] != "delete" {
                entries.push(event["entry"].clone());
            }
        }
        if history.len() < 100 {
            history.push(event);
        }
    }
    Ok(
        json!({"viewerId":viewer,"manager":view.manager,"members":members,
              "entries":entries,"positions":positions,"history":history}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture() -> (Connection, HashMap<String, String>) {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch("
            CREATE TABLE users(id,name,disabled);
            CREATE TABLE campaign_memberships(campaignId,userId,role);
            CREATE TABLE investigation_events(seq INTEGER PRIMARY KEY,campaignId,entryId,revision,action,actor,actorId,snapshot);
            INSERT INTO users VALUES(1,'A',0),(2,'b@test',0),(3,'GM',0);
            INSERT INTO campaign_memberships VALUES(1,1,'player'),(1,2,'player'),(1,3,'gm'),(2,1,'owner');
        ").unwrap();
        (
            db,
            HashMap::from([
                ("entity:abc".into(), "Alias".into()),
                ("slug:inn".into(), "Inn".into()),
            ]),
        )
    }

    fn append(db: &Connection, key: &str, revision: i64, audience: &str, action: &str) {
        let data = json!({"id":key, "authorId":1,"source":"entity:abc","target":"slug:inn",
            "updatedAt":"now","recipients":if audience=="selected" {vec![2]} else {vec![]},
            "revision":revision,"audience":audience});
        db.execute(
            "INSERT INTO investigation_events VALUES(NULL,1,?1,?2,?3,'A',1,?4)",
            rusqlite::params![key, revision, action, data.to_string()],
        )
        .unwrap();
    }

    #[test]
    fn history_checks_both_audiences_and_projects_current_ids() {
        let (db, mut ids) = fixture();
        append(&db, "a", 10, "author", "create");
        append(&db, "a", 11, "selected", "update");
        append(&db, "b", 12, "all", "create");
        append(&db, "b", 13, "author", "update");
        db.execute_batch(
            r#"INSERT INTO investigation_events VALUES
          (NULL,1,'layout:entity:abc',14,'create','A',1,'{"x":10,"y":-10,"updatedAt":"now"}'),
          (NULL,2,'a',15,'create','A',1,'{}')"#,
        )
        .unwrap();
        let peer = read(&db, 1, 2, &ids).unwrap();
        assert_eq!(
            peer["members"],
            json!([{"id":1,"name":"A"},{"id":2,"name":"#2"}])
        );
        assert_eq!(
            peer["positions"],
            json!([{"source":"Alias","x":10,"y":-10,"revision":14}])
        );
        assert_eq!(peer["entries"].as_array().unwrap().len(), 1);
        assert_eq!(peer["entries"][0]["recipients"], json!([]));
        assert_eq!(peer["history"].as_array().unwrap().len(), 2);
        assert_eq!(peer["history"][0]["action"], "move");
        assert_eq!(peer["history"][1]["entry"]["target"], "Inn");
        assert!(!peer.to_string().contains("entity:abc"));
        let gm = read(&db, 1, 3, &ids).unwrap();
        assert_eq!(gm["history"].as_array().unwrap().len(), 5);
        assert_eq!(gm["entries"][1]["recipients"], json!([2]));
        ids.remove("slug:inn");
        assert_eq!(read(&db, 1, 3, &ids).unwrap()["entries"], json!([]));
        db.execute("DELETE FROM campaign_memberships WHERE userId=2", [])
            .unwrap();
        assert!(read(&db, 1, 2, &ids).is_err());
    }

    #[test]
    fn history_limit_never_truncates_live_entries_or_revives_deleted_notes() {
        let (db, ids) = fixture();
        append(&db, "old", 1, "all", "create");
        append(&db, "gone", 2, "all", "create");
        append(&db, "gone", 3, "all", "delete");
        for i in 4..110 {
            append(&db, "active", i, "all", "update");
        }
        let peer = read(&db, 1, 2, &ids).unwrap();
        assert_eq!(peer["history"].as_array().unwrap().len(), 100);
        assert_eq!(peer["history"][99]["id"], 10);
        assert_eq!(peer["entries"].as_array().unwrap().len(), 2);
        assert_eq!(peer["entries"][1]["id"], "old");
    }
}
