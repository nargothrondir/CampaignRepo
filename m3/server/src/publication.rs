// M3 accepts a narrow, explicit fixture dialect. Reject unsupported markup before serving it.
use super::{Reply, deny, reply};
use anyhow::{Context, Result, ensure};
use regex::Regex;
use rusqlite::{Connection, params};
use serde_json::{Value, json};
use sha1::{Digest, Sha1};
use std::{
    collections::{HashMap, HashSet},
    fs,
    os::unix::fs::MetadataExt,
    path::Path,
    sync::LazyLock,
};

pub fn safe(s: &str) -> bool {
    !s.is_empty()
        && !s.starts_with('.')
        && s.chars().all(|c| c.is_alphanumeric() || "-_.".contains(c))
}
pub fn file(p: &Path, max: u64) -> Result<Vec<u8>> {
    ensure!(p.canonicalize()? == p);
    let m = p.symlink_metadata()?;
    ensure!(m.is_file() && m.nlink() == 1 && m.len() <= max);
    Ok(fs::read(p)?)
}
pub struct Snapshot {
    pub ids: HashMap<String, String>,
    pub sources: HashMap<String, String>,
    pub pages: Vec<Value>,
    pub nodes: Vec<Value>,
    media: HashMap<String, (Vec<u8>, bool)>,
    virtuals: HashMap<String, String>,
}

static LINK: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"!?\[\[([^\]|]+)(?:\|([^\]]+))?\]\]").unwrap());
static PERSON: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^person-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$").unwrap());
fn plain(s: &str) -> Result<&str> {
    let lower = s.to_lowercase();
    ensure!(
        !lower.contains(":::")
            && !lower.contains("wiki/media")
            && !lower.contains("campaign-media")
            && !s.contains(['[', ']', '<', '>'])
    );
    Ok(s)
}
type Targets = HashMap<String, (String, String, bool)>;
type Media = HashMap<String, (Vec<u8>, bool)>;

// A nested group never grants access through a denied ancestor. Discard even
// authorized text inside an unterminated block, matching stripGmBlocks.
fn audience(text: &str, groups: &HashSet<&str>, media: &Media) -> Result<String> {
    static BLOCK: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r#"(?i):::(gm|secret(?:[ \t]+group="([^"\r\n]+)")?|gallery|include)?"#).unwrap()
    });
    let mut out = String::new();
    let mut stack = Vec::new();
    let mut allowed = true;
    let mut pos = 0;
    for cap in BLOCK.captures_iter(text) {
        let token = cap.get(0).context("marker")?;
        if allowed {
            out.push_str(&text[pos..token.start()]);
        }
        if let Some(kind) = cap.get(1) {
            ensure!(stack.len() < 32);
            let group = cap.get(2).map(|v| v.as_str());
            ensure!(!allowed || group.is_some() || !kind.as_str().eq_ignore_ascii_case("secret"));
            let include = kind.as_str().eq_ignore_ascii_case("include");
            let gallery = kind.as_str().eq_ignore_ascii_case("gallery");
            stack.push((allowed, out.len(), include, gallery));
            allowed &= group.is_some_and(|name| groups.contains(name))
                || ((include || gallery) && stack.len() == 1);
        } else {
            let (parent, offset, include, gallery) = stack.pop().context("unmatched close")?;
            if allowed && (include || gallery) {
                let inner = out.split_off(offset);
                if include {
                    let item = inner.trim();
                    ensure!(
                        item.starts_with("[[")
                            && LINK.find(item).is_some_and(|m| m.as_str() == item)
                    );
                    out.push('!');
                    out.push_str(item);
                } else {
                    for line in inner.lines() {
                        let path = line.split('|').next().unwrap_or_default().trim();
                        if approved(path, media).is_some() {
                            out.push_str(&format!("![]({path})\n"));
                        }
                    }
                }
            }
            allowed = parent;
        }
        pos = token.end();
    }
    if stack.is_empty() {
        out.push_str(&text[pos..]);
    } else {
        out.truncate(stack[0].1);
    }
    Ok(out)
}

fn approved<'a>(target: &'a str, media: &Media) -> Option<std::borrow::Cow<'a, str>> {
    let key = target
        .strip_prefix("/wiki/media/")
        .or_else(|| target.strip_prefix("wiki/media/"))
        .unwrap_or(target);
    percent_encoding::percent_decode_str(key)
        .decode_utf8()
        .ok()
        .filter(|k| media.get(k.as_ref()).is_some_and(|(_, allowed)| *allowed))
}

// Only verified local images or ordinary web links survive. Reject ambiguous
// markup instead of interpreting pieces of it in a more permissive renderer.
fn markdown(text: &str, media: &Media) -> Result<String> {
    static URL: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"(!?)\[([^\[\]\r\n]*)\]\(([^()\s\[\]]+)\)").unwrap());
    let mut out = String::new();
    let mut pos = 0;
    for cap in URL.captures_iter(text) {
        let m = cap.get(0).context("link")?;
        out.push_str(plain(&text[pos..m.start()])?);
        let target = &cap[3];
        if let Some(key) = approved(target, media) {
            out.push_str(&format!(
                "{}[{}](wiki/media/{key})",
                &cap[1],
                plain(&cap[2])?
            ));
        } else if cap[1].is_empty()
            && (target.starts_with("http://") || target.starts_with("https://"))
        {
            plain(target)?;
            plain(&cap[2])?;
            out.push_str(m.as_str());
        }
        pos = m.end();
    }
    out.push_str(plain(&text[pos..])?);
    Ok(out)
}

#[cfg(test)]
fn clean(text: &str, targets: &Targets) -> Result<(String, Vec<Value>)> {
    project(text, targets, &HashSet::new(), &Media::new())
}
fn project(
    text: &str,
    targets: &Targets,
    groups: &HashSet<&str>,
    media: &Media,
) -> Result<(String, Vec<Value>)> {
    let visible = audience(text, groups, media)?;
    let mut links = vec![];
    let mut output = String::new();
    let mut start = 0;
    for cap in LINK.captures_iter(&visible) {
        ensure!(links.len() < 4096 && output.len() <= 2 << 20);
        let m = cap.get(0).context("wiki link")?;
        output.push_str(&markdown(&visible[start..m.start()], media)?);
        let key = cap[1].trim();
        if let Some((id, name, masked)) = targets.get(&key.to_lowercase()) {
            if *masked {
                output.push_str(&format!("[[{id}|{name}]]"));
                links.push(json!({"target":id,"label":name}));
            } else {
                let label = plain(cap.get(2).map_or(key, |v| v.as_str().trim()))?;
                output.push_str(m.as_str());
                links.push(json!({"target":key,"label":label}));
            }
        }
        start = m.end();
    }
    output.push_str(&markdown(&visible[start..], media)?);
    Ok((output, links))
}
fn strings(v: &Value) -> Result<Vec<&str>> {
    if v.is_null() {
        return Ok(vec![]);
    }
    v.as_array()
        .context("list")?
        .iter()
        .map(|s| plain(s.as_str().context("string")?))
        .collect()
}
pub fn load(root: &Path, repo: &str, campaign: i64) -> Result<Snapshot> {
    load_for(root, repo, campaign, &[])
}
pub fn load_for(root: &Path, repo: &str, campaign: i64, groups: &[String]) -> Result<Snapshot> {
    ensure!(safe(repo));
    snapshot(&root.join(repo), campaign, None, groups)
}

// Ignore only temporary names from the pinned writer. Never serve or remove them.
pub fn temporary(name: &str) -> bool {
    static TEMP: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"^\.campaignrepo-tmp-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$").unwrap()
    });
    TEMP.is_match(name)
}

// Evaluate the same limits and projection before recording a durable write.
pub fn load_candidate(
    base: &Path,
    campaign: i64,
    change: Option<(&str, &str)>,
) -> Result<Snapshot> {
    snapshot(base, campaign, change, &[])
}
fn snapshot(
    base: &Path,
    campaign: i64,
    change: Option<(&str, &str)>,
    groups: &[String],
) -> Result<Snapshot> {
    let groups = groups.iter().map(String::as_str).collect::<HashSet<_>>();
    let wiki = base.join("wiki");
    let dir = wiki.join("pages");
    ensure!(dir.canonicalize()? == dir);
    let mut files = std::collections::BTreeSet::new();
    for (i, entry) in fs::read_dir(&dir)?.enumerate() {
        ensure!(i < 272);
        let name = entry?.file_name().into_string().ok().context("filename")?;
        if !temporary(&name) {
            files.insert(name);
        }
    }
    if let Some((slug, _)) = change {
        ensure!(safe(slug));
        files.insert(format!("{slug}.md"));
    }
    ensure!(files.len() <= 256);
    let mut blocked = HashSet::new();
    let mut targets = HashMap::new();
    let mut visible = vec![];
    let mut public_ids = HashSet::new();
    let mut budget = 8 << 20;
    let mut s = Snapshot {
        ids: HashMap::new(),
        sources: HashMap::new(),
        pages: vec![],
        nodes: vec![],
        media: HashMap::new(),
        virtuals: HashMap::new(),
    };
    for filename in files {
        let path = dir.join(&filename);
        if filename == ".gitkeep" && file(&path, 0)?.is_empty() {
            continue;
        }
        let source = filename.strip_suffix(".md").context("page")?;
        ensure!(safe(source));
        let raw = match change {
            Some((slug, text)) if source == slug => {
                ensure!(text.len() as u64 <= budget.min(256 << 10));
                text.to_owned()
            }
            _ => String::from_utf8(file(&path, budget.min(256 << 10))?)?,
        };
        budget -= raw.len() as u64;
        let (fields, body) = raw
            .strip_prefix("---\n")
            .context("header")?
            .split_once("\n---\n")
            .context("body")?;
        // The pinned Next.js editor emits block YAML after a JSON seed.
        let fm: Value = serde_yaml_ng::from_str(fields)?;
        ensure!(
            fm.is_object()
                && fm["portrait"].is_null()
                && fm["image"].is_null()
                && fm["logo"].is_null()
        );
        ensure!(
            fm.get("hidePortraitFromPlayers")
                .is_none_or(Value::is_boolean)
        );
        if fm["hidePortraitFromPlayers"] == true && !fm["cover"].is_null() {
            let cover = fm["cover"]
                .as_str()
                .context("hidden portrait")?
                .strip_prefix("wiki/media/")
                .context("media path")?;
            ensure!(safe(cover));
            blocked.insert(cover.to_owned());
        }
        if fm["visibility"] != "players" || fm["approvalStatus"] != "approved" {
            continue;
        }
        ensure!(fm.get("playerName").is_none_or(Value::is_string));
        let alias = fm["playerName"].as_str().unwrap_or("").trim();
        let masked = !alias.is_empty();
        let id = fm["playerId"].as_str().unwrap_or(source);
        ensure!((!masked && id == source) || PERSON.is_match(id));
        ensure!(public_ids.insert(id.to_lowercase()));
        let name = plain(if masked {
            alias
        } else {
            fm["name"].as_str().context("name")?
        })?
        .to_owned();
        ensure!(name.len() <= 1024 && !name.contains(['|', '\n', '\r']));
        let key = fm["entityId"]
            .as_str()
            .map_or_else(|| format!("slug:{source}"), |v| format!("entity:{v}"));
        ensure!(s.ids.insert(key, id.to_owned()).is_none());
        s.sources.insert(source.to_owned(), id.to_owned());
        let mut names = vec![
            source,
            id,
            name.as_str(),
            fm["name"].as_str().context("name")?,
        ];
        names.extend(strings(&fm["aliases"])?);
        for key in names {
            let value = (
                id.to_owned(),
                name.clone(),
                masked || (source != id && key.to_lowercase() == source.to_lowercase()),
            );
            ensure!(
                targets
                    .insert(key.to_lowercase(), value.clone())
                    .is_none_or(|old| old == value)
            );
        }
        visible.push((
            id.to_owned(),
            name,
            masked,
            fm,
            body.trim_start().to_owned(),
        ));
    }
    let media = wiki.join("media");
    let grants: Value = serde_json::from_slice(&file(&media.join("media.json"), 65536)?)?;
    for (path, grant) in grants.as_object().context("media grants")? {
        let name = path.strip_prefix("wiki/media/").context("media grant")?;
        ensure!(safe(name) && name.ends_with(".png"));
        let bytes = file(&media.join(name), budget.min(2 << 20))?;
        budget -= bytes.len() as u64;
        let allowed = grant["playerVisible"] == true
            && !blocked.contains(name)
            && grant["publishedSha"] == format!("{:x}", Sha1::digest(&bytes));
        s.media.insert(name.to_owned(), (bytes, allowed));
    }
    for (slug, name, masked, fm, body) in visible {
        let category = plain(fm["category"].as_str().context("category")?)?.to_lowercase();
        let (content, links) = if masked {
            (String::new(), vec![])
        } else {
            project(&body, &targets, &groups, &s.media)?
        };
        let summary = if masked {
            plain(fm["playerDescription"].as_str().unwrap_or(""))?.to_string()
        } else {
            project(
                fm["summary"].as_str().unwrap_or(""),
                &targets,
                &groups,
                &s.media,
            )?
            .0
        };
        let tags = if masked {
            vec![]
        } else {
            strings(&fm["tags"])?
        };
        let aliases = if masked {
            vec![]
        } else {
            strings(&fm["aliases"])?
        };
        let mut front = json!({"name":name,"category":category,"type":category,"visibility":"players","approvalStatus":"approved","knownToPlayers":true,"summary":summary,"aliases":aliases,"tags":tags,"keyLinks":[],"relationships":[]});
        let mut node = json!({"name":name,"category":category,"slug":slug,"summary":summary,"tags":tags,"visibility":"players","approvalStatus":"approved","keyLinks":[],"outgoingLinks":[],"backlinks":[]});
        if !masked {
            let resolve = |v: &Value| {
                v.as_str()
                    .and_then(|s| targets.get(&s.trim().to_lowercase()))
            };
            if let Some(keys) = fm["keyLinks"].as_array() {
                front["keyLinks"] = json!(
                    keys.iter()
                        .filter_map(resolve)
                        .map(|v| &v.0)
                        .collect::<Vec<_>>()
                );
                node["keyLinks"] = front["keyLinks"].clone();
            }
            if let Some((target, _, _)) = resolve(&fm["parent"]) {
                front["parent"] = json!(target);
            }
            for key in ["eventDate", "timelineDate", "era", "track"] {
                if let Some(value) = fm[key].as_str().filter(|v| !v.is_empty()) {
                    front[key] = json!(plain(value)?);
                }
            }
            let mut relations = vec![];
            if let Some(rows) = fm["relationships"].as_array() {
                for row in rows {
                    if !row.get("hidden").is_none_or(|v| v == false) {
                        continue;
                    }
                    let Some((target, _, false)) = resolve(&row["target"]) else {
                        continue;
                    };
                    let Some(kind) = row["type"].as_str().filter(|s| !s.is_empty()) else {
                        continue;
                    };
                    let mut relation = json!({"target":target,"type":plain(kind)?});
                    if let Some(label) = row["label"].as_str().filter(|s| !s.is_empty()) {
                        relation["label"] = json!(plain(label)?);
                    }
                    relations.push(relation);
                }
            }
            front["relationships"] = json!(relations);
        }
        if fm["hidePortraitFromPlayers"] == true {
            front["coverDisplay"] = json!("none")
        } else if let Some(display) = fm["coverDisplay"].as_str() {
            ensure!(matches!(display, "none" | "portrait" | "banner" | "auto"));
            front["coverDisplay"] = json!(display)
        }
        if let Some(cover) = fm["cover"].as_str() {
            let path = cover.strip_prefix("wiki/media/").context("cover")?;
            if s.media.get(path).is_some_and(|(_, ok)| *ok) {
                let public = if masked {
                    s.virtuals.insert(format!("{slug}.jpg"), path.to_owned());
                    format!("~portrait/{slug}.jpg")
                } else {
                    path.to_owned()
                };
                front["cover"] = json!(if masked { public.as_str() } else { cover });
                if front["coverDisplay"] != "none" {
                    node["image"] = json!(format!("/campaign-media/{campaign}/{public}"))
                }
            }
        }
        s.nodes.push(node);
        s.pages.push(json!({"slug":slug,"frontmatter":front,"content":content,"raw":"","outgoingLinks":links,"backlinks":[]}));
    }
    Ok(s)
}

impl Snapshot {
    pub fn media(&self, path: &[&str], player: bool) -> Reply {
        let (key, restricted) = match path {
            [name] => (*name, player),
            ["~portrait", id] => match self.virtuals.get(*id) {
                Some(key) => (key.as_str(), true),
                None => return deny(404),
            },
            _ => return deny(404),
        };
        match self.media.get(key) {
            Some((bytes, ok)) if !restricted || *ok => reply(200, "image/png", bytes.clone()),
            _ => deny(404),
        }
    }
    pub fn search(&self, id: i64, name: &str, q: &str) -> Result<Value> {
        let db = Connection::open_in_memory()?;
        db.execute_batch("CREATE VIRTUAL TABLE visible USING fts5(id UNINDEXED,campaignId UNINDEXED,campaignName,slug UNINDEXED,title,category,summary,tags,aliases,body)")?;
        for p in &self.pages {
            let slug = p["slug"].as_str().unwrap();
            let fm = &p["frontmatter"];
            db.execute(
                "INSERT INTO visible VALUES (?,?,?,?,?,?,?,?,?,?)",
                params![
                    format!("{id}:{slug}"),
                    id,
                    name,
                    slug,
                    fm["name"].as_str(),
                    fm["category"].as_str(),
                    fm["summary"].as_str(),
                    strings(&fm["tags"])?.join(" "),
                    strings(&fm["aliases"])?.join(" "),
                    p["content"].as_str()
                ],
            )?;
        }
        let query = q
            .chars()
            .take(512)
            .collect::<String>()
            .split_whitespace()
            .take(32)
            .map(|t| format!("\"{}\"", t.replace('"', "\"\"")))
            .collect::<Vec<_>>()
            .join(" ");
        let mut stmt = db.prepare(
            "SELECT id,slug,title,category,summary,tags,aliases FROM visible
             WHERE (?1='' OR rowid IN (SELECT rowid FROM visible(?1)))
             ORDER BY title,slug LIMIT 50",
        )?;
        let rows = stmt
            .query_map([query], |r| {
                Ok(json!({
                    "id":r.get::<_,String>(0)?, "campaignId":id, "campaignName":name,
                    "slug":r.get::<_,String>(1)?, "title":r.get::<_,String>(2)?,
                    "category":r.get::<_,String>(3)?, "summary":r.get::<_,String>(4)?,
                    "tags":r.get::<_,String>(5)?, "aliases":r.get::<_,String>(6)?,
                    "visibility":"players", "approvalStatus":"approved"
                }))
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(json!({"results":rows,"mutedHidden":0}))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn secret_closures_do_not_reopen_an_outer_block() {
        let targets = HashMap::new();
        for text in [
            "ok:::gmhidden:::secret payload:::still hidden:::",
            "ok:::GMouter:::gallery hidden:::more",
            "ok:::gmno close",
        ] {
            assert_eq!(clean(text, &targets).unwrap().0, "ok");
        }
        assert!(clean(":::secret group=unknown", &targets).is_err());
        assert!(clean("<img src=x>", &targets).is_err());
    }

    #[test]
    fn replace_custom_labels_and_drop_unknown_targets() {
        let targets = HashMap::from([("real".into(), ("public".into(), "Alias".into(), true))]);
        let (text, links) = clean("[[real|Real Name]][[hidden]]", &targets).unwrap();
        assert_eq!(text, "[[public|Alias]]");
        assert_eq!(links, vec![json!({"target":"public","label":"Alias"})]);
    }

    #[test]
    fn groups_never_override_other_boundaries() -> Result<()> {
        let night = HashSet::from(["Ночь"]);
        let text =
            r#"start:::secret group="Ночь"yes:::gmno:::more:::secret group="day"no:::ok:::end"#;
        assert_eq!(audience(text, &night, &Media::new())?, "startyesmoreokend");
        assert_eq!(audience(text, &HashSet::new(), &Media::new())?, "startend");
        assert_eq!(
            audience(
                r#"x:::gm:::secret group="Ночь"hidden::::::"#,
                &night,
                &Media::new()
            )?,
            "x"
        );
        assert_eq!(
            audience(
                r#"x:::secret group="Ночь"unfinished"#,
                &night,
                &Media::new()
            )?,
            "x"
        );
        Ok(())
    }
    #[test]
    fn embeds_and_images_follow_publication() -> Result<()> {
        let targets = HashMap::from([
            ("real".into(), ("public".into(), "Alias".into(), true)),
            ("known".into(), ("known".into(), "Known".into(), false)),
        ]);
        let media = HashMap::from([
            ("a.png".into(), (vec![], true)),
            ("b.png".into(), (vec![], false)),
        ]);
        let (view, links) = project(
            "![[missing]]:::include [[Known]]:::![[real|Do not show]]![alt](wiki/media/a.png)![blocked](b.png)![remote](https://example.test/a.png)[site](https://example.test)",
            &targets,
            &HashSet::new(),
            &media,
        )?;
        assert_eq!(
            view,
            "![[Known]][[public|Alias]]![alt](wiki/media/a.png)[site](https://example.test)"
        );
        assert_eq!(links.len(), 2);
        assert_eq!(
            project(
                ":::gallery\na.png|caption\nb.png|private\n:::",
                &targets,
                &HashSet::new(),
                &media
            )?
            .0,
            "![](wiki/media/a.png)\n"
        );
        Ok(())
    }
}
