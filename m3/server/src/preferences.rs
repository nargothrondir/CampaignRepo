// The caller holds a live membership (manager for writes and private settings) and transaction on this local campaign.
// Every section shares a single file revision, so concurrent changes conflict.
use super::{access, wiki_write};
use anyhow::{Context, Result, ensure};
use campaignrepo_reader::publication;
use rusqlite::{Connection, Transaction};
use serde_json::{Value, json};
use std::{collections::HashSet, fs, io::ErrorKind, path::Path};

const CONFIG: &str = "wiki/campaign.yaml";
type Response = (u16, Value);

fn parse(bytes: &[u8]) -> Result<Value> {
    let yaml: serde_yaml_ng::Value = serde_yaml_ng::from_slice(bytes)?;
    let value = serde_json::to_value(&yaml)?;
    ensure!(
        value.is_object()
            && serde_yaml_ng::from_str::<serde_yaml_ng::Value>(&serde_json::to_string(&value)?)?
                == yaml
    );
    Ok(value)
}

fn muted(input: &Value) -> Result<Value> {
    let tags = input.as_array().context("tags")?;
    ensure!(tags.len() <= 20);
    let mut out = Vec::new();
    for tag in tags {
        let mut entry = tag.as_str().context("tag")?.trim().to_lowercase();
        ensure!(entry.encode_utf16().count() <= 50 && !entry.contains(['\n', '\r']));
        if let Some((kind, name)) = entry.split_once(':')
            && kind.trim() == "category"
        {
            entry = format!("category:{}", name.trim());
        }
        if !entry.is_empty() && entry != "category:" && !out.contains(&entry) {
            out.push(entry)
        }
    }
    Ok(json!(out))
}

fn categories(items: &Value, presets: &Value, prior: &Value) -> Result<Value> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for item in items.as_array().context("categories")? {
        let label = item
            .as_str()
            .or_else(|| item["label"].as_str())
            .context("label")?
            .trim();
        ensure!((1..=60).contains(&label.encode_utf16().count()));
        let builtin = presets
            .as_array()
            .context("defaults")?
            .iter()
            .find(|entry| {
                let name = entry["label"].as_str().unwrap_or_default();
                [
                    name,
                    name.trim_end_matches('s'),
                    entry["id"].as_str().unwrap_or_default(),
                ]
                .iter()
                .any(|s| s.eq_ignore_ascii_case(label))
            });
        let id = if let Some(key) = item["id"].as_str() {
            // Do not rename a stable custom ID when a label changes.
            key.to_owned()
        } else if let Some(entry) = builtin {
            entry["id"].as_str().context("preset")?.to_owned()
        } else {
            wiki_write::slugify(label).replace('-', "_").to_lowercase()
        };
        ensure!(
            publication::safe(&id)
                && id == wiki_write::slugify(&id).replace('-', "_").to_lowercase()
                && id.encode_utf16().count() <= 40
                && seen.insert(id.to_lowercase())
        );
        let mut row = prior
            .as_array()
            .and_then(|rows| rows.iter().find(|r| r["id"] == id))
            .cloned()
            .unwrap_or_else(|| json!({}));
        row["id"] = json!(id);
        row["label"] = json!(label);
        out.push(row);
    }
    Ok(if out.is_empty() {
        presets.clone()
    } else {
        Value::Array(out)
    })
}

fn properties(input: &Value, prior: &Value) -> Result<Value> {
    let mut out = json!({});
    for (id, entries) in input.as_object().context("properties")? {
        ensure!(
            publication::safe(id)
                && id.as_str() == wiki_write::slugify(id).replace('-', "_").to_lowercase()
                && id.encode_utf16().count() <= 40
        );
        let mut rows = vec![];
        let mut names = HashSet::new();
        for entry in entries.as_array().context("property list")? {
            let name = entry["name"].as_str().context("property name")?;
            ensure!((1..=60).contains(&name.trim().encode_utf16().count()) && names.insert(name));
            let mut row = prior[id]
                .as_array()
                .and_then(|items| items.iter().find(|v| v["name"] == name))
                .cloned()
                .unwrap_or_else(|| json!({"type":"text"}));
            for (key, value) in entry.as_object().context("property")? {
                let valid = match key.as_str() {
                    "name" | "placeholder" => value.is_string(),
                    "type" => matches!(
                        value.as_str(),
                        Some(
                            "text"
                                | "textarea"
                                | "number"
                                | "select"
                                | "choice"
                                | "checkbox"
                                | "date"
                                | "counter"
                                | "link"
                                | "formula"
                        )
                    ),
                    "options" => value
                        .as_array()
                        .is_some_and(|values| values.iter().all(Value::is_string)),
                    "min" | "max" => value.is_number(),
                    "formula" => value
                        .as_str()
                        .is_some_and(|v| v.encode_utf16().count() <= 240),
                    "description" => value
                        .as_str()
                        .is_some_and(|v| v.encode_utf16().count() <= 280),
                    _ => continue,
                };
                ensure!(valid);
                row[key] = value.clone();
            }
            rows.push(row);
        }
        out[id] = Value::Array(rows);
    }
    Ok(out)
}

fn theme(input: &Value, strict: bool) -> Result<Value> {
    let mut out = json!({});
    for (key, value) in input.as_object().context("theme")? {
        let Some(v) = value.as_str().map(str::trim) else {
            ensure!(!strict);
            continue;
        };
        if v.is_empty() && key != "preset" {
            continue;
        }
        let valid = match key.as_str() {
            "preset" => matches!(
                v,
                "" | "fantasy"
                    | "horror"
                    | "scifi"
                    | "generic"
                    | "traveller"
                    | "vampire"
                    | "mage"
                    | "dark-ages-vampire"
                    | "king-in-yellow"
            ),
            "displayFont" => matches!(
                v,
                "Fraunces" | "Cinzel" | "Cormorant Garamond" | "Uncial Antiqua" | "IM Fell English"
            ),
            "accent" | "accent2" => v.strip_prefix('#').is_some_and(|s| {
                matches!(s.len(), 3 | 6) && s.bytes().all(|b| b.is_ascii_hexdigit())
            }),
            "banner" | "logo" => v
                .strip_prefix("wiki/media/")
                .is_some_and(|s| publication::safe(s) && s.ends_with(".png") && !s.contains("..")),
            _ => continue,
        };
        if valid {
            out[key] = json!(v)
        } else {
            ensure!(!strict)
        }
    }
    Ok(out)
}

fn dashboard(input: &Value) -> Value {
    const KNOWN: [&str; 9] = [
        "calendar",
        "counts",
        "timeline",
        "quicklinks",
        "sessions",
        "quests",
        "review",
        "health",
        "activity",
    ];
    let mut widgets = vec![];
    if let Some(entries) = input["widgets"].as_array() {
        for id in entries.iter().filter_map(Value::as_str) {
            if KNOWN.contains(&id) && !widgets.contains(&id) {
                widgets.push(id)
            }
        }
    }
    if widgets.is_empty() {
        widgets.extend(KNOWN);
    }
    json!({"widgets":widgets})
}

fn error(status: u16, message: &str) -> Response {
    (status, json!({"error":message}))
}
pub fn handle(
    tx: Transaction<'_>,
    cid: i64,
    dir: &Path,
    section: &str,
    method: &str,
    body: &Value,
    db: &Connection,
) -> Result<Response> {
    let key = match section {
        "categories" => "categories",
        "category-properties" => "categoryProperties",
        "muted-tags" => "mutedTags",
        "theme" => "theme",
        "dashboard" => "dashboard",
        _ => return Ok(error(404, "Not found")),
    };
    let path = dir.join(CONFIG);
    ensure!(dir.join("wiki").canonicalize()? == dir.join("wiki"));
    let (mut doc, expected) = match fs::symlink_metadata(&path) {
        Ok(_) => {
            let bytes = publication::file(&path, 512 << 10)?;
            (parse(&bytes)?, Some(wiki_write::sha(&bytes)))
        }
        Err(e) if e.kind() == ErrorKind::NotFound => (json!({}), None),
        Err(e) => return Err(e.into()),
    };
    let game: String = tx.query_row("SELECT gameType FROM campaigns WHERE id=?", [cid], |r| {
        r.get(0)
    })?;
    let catalog = access::PACKS.get().context("packs")?;
    let preset = catalog
        .get(&game)
        .or_else(|| catalog.get("Custom"))
        .context("game")?;
    let defaults = parse(preset[CONFIG].as_str().context("defaults")?.as_bytes())?;
    let prior = doc.get(key).cloned().unwrap_or_else(|| match key {
        "categories" => defaults["categories"].clone(),
        "mutedTags" => json!([]),
        _ => json!({}),
    });
    if method == "GET" {
        let value = match key {
            "dashboard" => {
                return Ok((
                    200,
                    json!({"dashboard":dashboard(&prior),"canManage":true,"sha":expected}),
                ));
            }
            "categories" => categories(&prior, &defaults[key], &prior)?,
            "mutedTags" => muted(&prior)?,
            "categoryProperties" => properties(&prior, &prior)?,
            _ => {
                let mut result = theme(&prior, false)?;
                let fallback = &defaults["theme"]["preset"];
                if result["preset"].as_str().is_none_or(str::is_empty)
                    || matches!(
                        (result["preset"].as_str(), fallback.as_str()),
                        (Some("fantasy"), Some("dark-ages-vampire"))
                            | (Some("horror"), Some("vampire" | "mage" | "king-in-yellow"))
                            | (Some("scifi"), Some("traveller"))
                    )
                {
                    result["preset"] = fallback.clone();
                }
                result
            }
        };
        return Ok((200, json!({(key):value,"sha":expected})));
    }
    if method != "PUT" {
        return Ok(error(405, "Method not allowed"));
    }
    let Some(revision) = body.get("sha") else {
        return Ok(error(428, "Revision required"));
    };
    if revision != &json!(expected) {
        return Ok(error(409, "Settings changed. Reload and compare."));
    }
    let updated = match key {
        "dashboard" if body[key]["widgets"].is_array() => Ok(dashboard(&body[key])),
        "dashboard" => return Ok(error(400, "Widget list required")),
        "mutedTags" => muted(&body["tags"]),
        "categories" => categories(&body[key], &defaults[key], &prior),
        "categoryProperties" => properties(&body[key], &prior),
        _ => theme(&body[key], true),
    };
    let Ok(value) = updated else {
        return Ok(error(400, "Invalid settings"));
    };
    if key == "dashboard" {
        ensure!(prior.is_object());
        doc[key] = prior;
        doc[key]["widgets"] = value["widgets"].clone();
    } else if key == "theme" {
        let mut merged = prior;
        ensure!(merged.is_object());
        for field in [
            "preset",
            "displayFont",
            "accent",
            "accent2",
            "banner",
            "logo",
        ] {
            if let Some(v) = value.get(field) {
                merged[field] = v.clone()
            } else if body[key].get(field).is_some() {
                merged.as_object_mut().context("theme")?.remove(field);
            }
        }
        doc[key] = merged;
    } else if key == "mutedTags" && value == json!([]) {
        doc.as_object_mut().context("config")?.remove(key);
    } else {
        doc[key] = value.clone()
    }
    let content = serde_json::to_string_pretty(&doc)? + "\n";
    if content.len() > 512 << 10 {
        return Ok(error(413, "Settings too large"));
    }
    ensure!(parse(content.as_bytes())? == doc);
    let sha = wiki_write::sha(content.as_bytes());
    let result = wiki_write::settings(tx, db, cid, dir, CONFIG, content, expected)?;
    if result.0 != 200 {
        return Ok(result);
    }
    Ok((200, json!({(key):value,"sha":sha})))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn dashboard_order() {
        assert_eq!(
            dashboard(&json!({"widgets":["timeline","bad","counts","timeline"]})),
            json!({"widgets":["timeline","counts"]})
        );
        assert_eq!(
            dashboard(&json!({"widgets":[]}))["widgets"]
                .as_array()
                .unwrap()
                .len(),
            9
        );
    }
    #[test]
    fn normalize_and_preserve_fields() -> Result<()> {
        let old = json!([{"id":"custom_id","label":"Old","extension":{"data":42}}]);
        let updated = categories(
            &json!([{"id":"custom_id","label":"Новое"}]),
            &json!([]),
            &old,
        )?;
        assert_eq!(updated[0]["extension"], old[0]["extension"]);
        assert_eq!(
            muted(&json!([" Category : Item ", "loot", "LOOT"]))?,
            json!(["category:item", "loot"])
        );
        let props = json!({"custom_id":[{"name":"Lives","type":"counter","max":5,"extra":true}]});
        assert_eq!(
            properties(&json!({"custom_id":[{"name":"Lives"}]}), &props)?,
            props
        );
        assert!(properties(&json!({"npc":[{"name":"x","type":"script"}]}), &props).is_err());
        assert!(theme(&json!({"accent":"url(bad)"}), true).is_err());
        assert!(theme(&json!({"logo":"../bad.png"}), true).is_err());
        assert!(parse(b"x: 1\nx: 2\n").is_err());
        Ok(())
    }
}
