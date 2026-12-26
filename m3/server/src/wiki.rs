// Local knowledge portal. Resolve the audience before touching the page tree.
use super::*;
use anyhow::Context;
use rusqlite::Transaction;
use serde_json::Value;
use std::{fs, path::Path};

pub fn route(path: &str, method: &str) -> bool {
    matches!(
        (method, path.split('/').collect::<Vec<_>>().as_slice()),
        ("GET", ["", "api", "campaigns", _, "wiki" | "pages"])
            | (
                "GET" | "PUT",
                [
                    "",
                    "api",
                    "campaigns",
                    _,
                    "categories" | "category-properties" | "theme" | "muted-tags" | "dashboard"
                ]
            )
            | ("GET" | "POST", ["", "api", "campaigns", _, "templates"])
            | ("PUT", ["", "api", "campaigns", _, "templates", _])
            | ("POST", ["", "api", "campaigns", _, "pages"])
            | (
                "PUT" | "GET" | "DELETE",
                ["", "api", "campaigns", _, "pages", _]
            )
            | (
                "POST" | "GET" | "DELETE",
                ["", "api", "campaigns", _, "pages", _, "watch"]
            )
    )
}

fn documents(dir: &Path, budget: &mut u64) -> Result<Vec<Value>> {
    ensure!(dir.canonicalize()? == dir);
    let mut docs = Vec::new();
    for (index, entry) in fs::read_dir(dir)?.enumerate() {
        ensure!(index < 272);
        let entry = entry?;
        let filename = entry.file_name().into_string().ok().context("filename")?;
        if publication::temporary(&filename) {
            continue;
        }
        if filename == ".gitkeep" && publication::file(&entry.path(), 0)?.is_empty() {
            continue;
        }
        let slug = filename.strip_suffix(".md").context("document")?;
        ensure!(publication::safe(slug));
        let data = publication::file(&entry.path(), (*budget).min(256 << 10))?;
        *budget -= data.len() as u64;
        let sha = wiki_write::sha(&data);
        let raw = String::from_utf8(data)?;
        let (header, body) = raw
            .strip_prefix("---\n")
            .context("header")?
            .split_once("\n---\n")
            .context("body")?;
        let front: Value = serde_yaml_ng::from_str(header)?;
        ensure!(front.is_object());
        ensure!(docs.len() < 256);
        docs.push(json!({"slug":slug,"sha":sha,"frontmatter":front,"body":body.trim_start()}));
    }
    docs.sort_by(|a, b| a["slug"].as_str().cmp(&b["slug"].as_str()));
    Ok(docs)
}

fn template_folder(game: &str) -> Result<Option<&'static Path>> {
    let Some(key) = access::PACKS
        .get()
        .and_then(|packs| packs.get(game))
        .and_then(Value::as_object)
        .and_then(|files| files.keys().find(|p| p.starts_with("wiki/templates/")))
    else {
        return Ok(None);
    };
    let folder = Path::new(key).parent().context("template directory")?;
    ensure!(
        folder
            .components()
            .all(|p| matches!(p, std::path::Component::Normal(_)))
    );
    Ok(Some(folder))
}

fn templates(dir: &Path, game: &str, budget: &mut u64) -> Result<Vec<Value>> {
    let Some(folder) = template_folder(game)? else {
        return Ok(vec![]);
    };
    let path = dir.join(folder);
    if !path.try_exists()? {
        return Ok(vec![]);
    }
    let mut docs = documents(&path, budget)?;
    for d in &mut docs {
        d["path"] = json!(format!(
            "{}/{}.md",
            folder.display(),
            d["slug"].as_str().context("slug")?
        ));
    }
    Ok(docs)
}

fn legacy_create(input: &Value, dir: &Path, game: &str) -> Result<Option<Value>> {
    let name = input["name"].as_str().unwrap_or_default().trim();
    let cat = input["category"].as_str().unwrap_or_default();
    let vis = input.get("visibility").map_or(Some("gm"), Value::as_str);
    if !(1..=180).contains(&name.encode_utf16().count())
        || !(1..=40).contains(&cat.len())
        || !cat
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"_/-".contains(&b))
        || !matches!(vis, Some("gm" | "players"))
        || input.get("content").is_some_and(|s| !s.is_string())
    {
        return Ok(None);
    }
    let mut front = json!({"summary":"","tags":[cat],"keyLinks":[],"aliases":[]});
    let body = if let Some(path) = input.get("templatePath") {
        let Some(template) = templates(dir, game, &mut (8 << 20))?
            .into_iter()
            .find(|t| t["path"] == *path)
        else {
            return Ok(None);
        };
        front = template["frontmatter"].clone();
        if let Some(fields) = front.as_object_mut() {
            for key in [
                "entityId",
                "sourceImport",
                "playerId",
                "playerName",
                "playerDescription",
            ] {
                fields.remove(key);
            }
        }
        regex::Regex::new("(?m)^# .*")?
            .replace(
                template["body"].as_str().context("template")?,
                regex::NoExpand(&format!("# {name}")),
            )
            .into_owned()
    } else if let Some(text) = input["content"].as_str().filter(|s| !s.trim().is_empty()) {
        text.to_owned()
    } else {
        let starters = &access::PACKS
            .get()
            .and_then(|p| p.get(game))
            .context("pack")?["$starters"];
        starters
            .get(cat)
            .unwrap_or(&starters["default"])
            .as_str()
            .context("starter")?
            .replace("CAMPAIGNREPO_M5_NAME", name)
    };
    front["name"] = json!(name);
    front["category"] = json!(cat);
    front["type"] = json!(cat);
    front["visibility"] = json!(vis);
    front["approvalStatus"] = json!("approved");
    front["knownToPlayers"] = json!(vis == Some("players"));
    Ok(Some(
        json!({"slug":wiki_write::slugify(name),"frontmatter":front,"body":body}),
    ))
}

pub fn handle(
    db: &Connection,
    tx: Transaction<'_>,
    root: &Path,
    req: &Request<Incoming>,
    viewer: i64,
    actor: &str,
    mut body: Value,
) -> Result<Reply> {
    let parts = req.uri().path().split('/').collect::<Vec<_>>();
    let Some(cid) = positive(parts[3]) else {
        return Ok(deny(404));
    };
    let row=tx.query_row("SELECT m.role,c.repo,c.localPath,c.gameType FROM campaign_memberships m JOIN campaigns c ON c.id=m.campaignId
      WHERE m.userId=? AND c.id=? AND c.storageBackend='local' AND m.role IN ('owner','gm','player')",(viewer,cid),
      |r|Ok((r.get::<_,String>(0)?,r.get::<_,String>(1)?,r.get::<_,String>(2)?,r.get::<_,String>(3)?))).optional()?;
    let Some((role, repo, local, game)) = row else {
        return Ok(deny(404));
    };
    let player = role == "player"
        || form_urlencoded::parse(req.uri().query().unwrap_or("").as_bytes())
            .any(|(k, v)| k == "mode" && v == "player");
    if player && !matches!(parts[4], "pages" | "wiki" | "dashboard" | "muted-tags") {
        return Ok(deny(403));
    }
    let write = req.method() != hyper::Method::GET;
    if (write || parts.len() == 7) && player {
        return Ok(deny(403));
    }
    let dir = root.join(&repo);
    let key = uuid::Uuid::parse_str(&repo)?;
    ensure!(
        key.get_version_num() == 4
            && key.get_variant() == uuid::Variant::RFC4122
            && key.to_string() == repo
    );
    ensure!(publication::safe(&repo) && dir == Path::new(&local) && dir.canonicalize()? == dir);
    let blocked: bool = tx.query_row(
        "SELECT EXISTS(
        SELECT 1 FROM write_operations WHERE campaignId=?1 AND state!='applied'
        UNION ALL SELECT 1 FROM campaign_page_cache WHERE campaignId=?1 AND dirty=1
        UNION ALL SELECT 1 FROM page_conflicts WHERE campaignId=?1
    ) OR (SELECT count(*) FROM campaigns WHERE repo=?2 AND storageBackend='local')!=1",
        (cid, &repo),
        |r| r.get(0),
    )?;
    ensure!(!blocked);
    if !matches!(parts[4], "pages" | "wiki" | "templates") {
        let (status, result) =
            preferences::handle(tx, cid, &dir, parts[4], req.method().as_str(), &body, db)?;
        if player && status == 200 {
            return Ok(json_response(
                status,
                match parts[4] {
                    "dashboard" => json!({"dashboard":result["dashboard"],"canManage":false}),
                    "muted-tags" => json!({"mutedTags":result["mutedTags"]}),
                    _ => return Ok(deny(403)),
                },
            ));
        }
        return Ok(json_response(status, result));
    }
    let slug = parts
        .get(5)
        .map(|raw| percent_encoding::percent_decode_str(raw).decode_utf8())
        .transpose()?;
    if slug.as_deref().is_some_and(|s| !publication::safe(s)) {
        return Ok(deny(404));
    }
    if parts[4] == "templates" {
        let mut remaining = 8 << 20;
        let list = templates(&dir, &game, &mut remaining)?;
        if !write {
            let output:Vec<_>=list.iter().map(|entry|json!({"slug":entry["slug"],"sha":entry["sha"],"path":entry["path"],"gameType":game,
                "name":entry["frontmatter"]["name"],"summary":entry["frontmatter"]["summary"],"category":entry["frontmatter"]["category"],"content":entry["body"]})).collect();
            return Ok(json_response(200, json!({"templates":output})));
        }
        let (path, mut fields, content, expected) = if let Some(key) = slug {
            let Some(doc) = list.iter().find(|t| t["slug"] == key.as_ref()) else {
                return Ok(deny(404));
            };
            if body["sha"] != doc["sha"] {
                return Ok(deny(409));
            }
            let mut fields = doc["frontmatter"].clone();
            let Some(input) = body["frontmatter"].as_object() else {
                return Ok(deny(400));
            };
            for k in ["name", "category", "summary", "tags"] {
                if let Some(v) = input.get(k) {
                    fields[k] = v.clone();
                }
            }
            let Some(text) = body["body"].as_str() else {
                return Ok(deny(400));
            };
            (
                doc["path"].as_str().context("path")?.to_owned(),
                fields,
                text.to_owned(),
                Some(doc["sha"].as_str().context("sha")?.to_owned()),
            )
        } else {
            if body["gameType"] != game || body.get("templatePath").is_some() || list.len() >= 256 {
                return Ok(deny(400));
            }
            let Some(data) = legacy_create(&body, &dir, &game)? else {
                return Ok(deny(400));
            };
            let key = data["slug"].as_str().context("slug")?;
            if !publication::safe(key) {
                return Ok(deny(400));
            }
            if list.iter().any(|t| {
                t["slug"]
                    .as_str()
                    .is_some_and(|s| s.to_lowercase() == key.to_lowercase())
            }) {
                return Ok(deny(409));
            }
            let base = template_folder(&game)?
                .context("active template folder")?
                .display();
            let mut fields = data["frontmatter"].clone();
            if let Some(summary) = body.get("summary") {
                fields["summary"] = summary.clone();
            }
            if let Some(tags) = body.get("tags") {
                fields["tags"] = tags.clone();
            }
            fields["visibility"] = json!("gm");
            fields["knownToPlayers"] = json!(false);
            (
                format!("{base}/{key}.md"),
                fields,
                data["body"].as_str().context("content")?.to_owned(),
                None,
            )
        };
        if !["name", "category"]
            .iter()
            .all(|k| fields[*k].as_str().is_some_and(|v| !v.trim().is_empty()))
            || fields
                .get("tags")
                .is_some_and(|v| v.as_array().is_none_or(|a| !a.iter().all(Value::is_string)))
            || fields.get("summary").is_some_and(|v| !v.is_string())
        {
            return Ok(deny(400));
        }
        fields["lastEditedBy"] = json!(actor);
        let header = serde_json::to_string(&fields)?;
        ensure!(serde_yaml_ng::from_str::<Value>(&header)? == fields);
        let text = format!("---\n{header}\n---\n\n{}", content.trim_start());
        if expected.is_some() {
            remaining += publication::file(&dir.join(&path), 256 << 10)?.len() as u64;
        }
        if text.len() as u64 > remaining.min(256 << 10) {
            return Ok(deny(413));
        }
        let (status, mut result) = wiki_write::settings(tx, db, cid, &dir, &path, text, expected)?;
        if status == 200 {
            result["template"] = json!({"name":fields["name"],"summary":fields["summary"],"slug":Path::new(&path).file_stem().and_then(|s|s.to_str()),"category":fields["category"],"content":content,"gameType":game,"path":path,"sha":result["sha"]});
        }
        return Ok(json_response(status, result));
    }
    if parts.len() == 7 {
        let (code, result) = wiki_write::watch(
            &tx,
            cid,
            &dir,
            slug.as_deref().context("watch")?,
            req.method().as_str(),
            viewer,
        )?;
        if code == 200 {
            tx.commit()?;
        }
        return Ok(json_response(code, result));
    }
    if req.method() == hyper::Method::DELETE {
        if let Some(header) = req.headers().get("if-match") {
            let value = header.to_str()?;
            let revision = value
                .strip_prefix('"')
                .and_then(|s| s.strip_suffix('"'))
                .unwrap_or(value);
            if body.get("sha").is_some_and(|v| v != revision) {
                return Ok(deny(409));
            }
            body["sha"] = json!(revision);
        }
        let (code, result) =
            wiki_write::delete(tx, cid, &dir, slug.as_deref().context("delete")?, &body, db)?;
        return Ok(json_response(code, result));
    }
    if write {
        let create = slug.is_none();
        if create && body.get("frontmatter").is_none() {
            let Some(converted) = legacy_create(&body, &dir, &game)? else {
                return Ok(deny(400));
            };
            body = converted;
        }
        let slug = slug
            .as_deref()
            .or_else(|| body["slug"].as_str())
            .unwrap_or_default()
            .to_owned();
        if !publication::safe(&slug) || !body["frontmatter"].is_object() {
            return Ok(deny(400));
        }
        if let Some(content) = body.get("content") {
            if body.get("body").is_some() {
                return Ok(deny(400));
            }
            body["body"] = content.clone();
        }
        if create && !body["template"].is_null() {
            let Some(template) = templates(&dir, &game, &mut (8 << 20))?
                .into_iter()
                .find(|v| {
                    v["path"] == body["template"]["path"] && v["sha"] == body["template"]["sha"]
                })
            else {
                return Ok(deny(409));
            };
            let mut fields = template["frontmatter"]
                .as_object()
                .context("template")?
                .clone();
            fields.extend(body["frontmatter"].as_object().context("input")?.clone());
            for key in [
                "entityId",
                "sourceImport",
                "playerId",
                "playerName",
                "playerDescription",
            ] {
                fields.remove(key);
            }
            body["frontmatter"] = Value::Object(fields);
            body["frontmatter"]["visibility"] = json!("gm");
            body["frontmatter"]["approvalStatus"] = json!("approved");
            body["frontmatter"]["type"] = body["frontmatter"]["category"].clone();
        }
        if body["ai"] == true {
            return Ok(deny(400));
        }
        body["frontmatter"]["lastEditedBy"] = json!(actor);
        let (code, result) = wiki_write::save(tx, cid, &dir, &slug, &body, create, db, viewer)?;
        return Ok(json_response(code, result));
    }
    let mut budget = 8 << 20;
    let portal = parts[4] == "wiki";
    let mut pages = if player {
        let snapshot = publication::load_for(root, &repo, cid, &live_groups(&tx, cid, viewer)?)?;
        if let Some(target) = slug.as_deref() {
            let target = if role != "player" {
                snapshot.sources.get(target).map_or(target, String::as_str)
            } else {
                target
            };
            return Ok(snapshot
                .pages
                .iter()
                .find(|p| p["slug"] == target)
                .map_or_else(|| deny(404), |p| json_response(200, json!({"page":p}))));
        }
        snapshot.pages
    } else {
        documents(&dir.join("wiki/pages"), &mut budget)?
    };
    if player {
        pages.sort_by(|a, b| a["slug"].as_str().cmp(&b["slug"].as_str()));
    }
    if portal {
        let templates = if player {
            for p in &mut pages {
                *p = json!({"slug":p["slug"],"body":p["content"],"frontmatter":p["frontmatter"]})
            }
            vec![]
        } else {
            templates(&dir, &game, &mut (8 << 20))?
        };
        return Ok(json_response(
            200,
            if player {
                json!({"pages":pages,"templates":templates})
            } else {
                json!({"pages":pages,"templates":templates,"gameType":game})
            },
        ));
    }
    if !player {
        for p in &mut pages {
            if let Some(obj) = p.as_object_mut() {
                let content = obj.remove("body").context("body")?;
                obj.insert("content".into(), content);
            }
        }
    }
    if let Some(target) = slug.as_deref() {
        return Ok(pages
            .iter()
            .find(|p| p["slug"] == target)
            .map_or_else(|| deny(404), |p| json_response(200, json!({"page":p}))));
    }
    Ok(json_response(
        200,
        json!({"pages":pages,"mutedTags":[],"cache":{"source":"storage","cached":false}}),
    ))
}
