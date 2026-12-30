// Opt-in M5 rehearsal. Never open the instance database or create a database.
use super::*;
use anyhow::Context;
use http_body_util::{BodyExt, Limited};
use rusqlite::{Transaction, TransactionBehavior};
use serde_json::Value;
use std::{
    fs,
    io::Write,
    os::unix::fs::{DirBuilderExt, MetadataExt, OpenOptionsExt},
    path::Path,
    sync::OnceLock,
};
use uuid::Uuid;

pub(super) static PACKS: OnceLock<serde_json::Map<String, Value>> = OnceLock::new();
pub fn enabled() -> bool {
    PACKS.get().is_some()
}
pub fn start() -> Result<()> {
    if env::var_os("M5_SYNTHETIC").is_none() {
        return Ok(());
    }
    let _ = fixture()?;
    let packs: serde_json::Map<String, Value> = serde_json::from_slice(&publication::file(
        &PathBuf::from(env::var("M5_PACKS")?),
        4 << 20,
    )?)?;
    ensure!(packs.contains_key("Custom"));
    ensure!(PACKS.set(packs).is_ok());
    Ok(())
}
fn fixture() -> Result<(Connection, PathBuf)> {
    let path = PathBuf::from(env::var("CAMPAIGNREPO_DB")?);
    let dir = path.parent().context("fixture")?;
    let root = dir.join("campaigns");
    let nonce = env::var("M5_SYNTHETIC")?;
    ensure!(
        dir.parent() == Some(Path::new("/tmp"))
            && dir
                .file_name()
                .unwrap()
                .to_string_lossy()
                .starts_with("campaignrepo-m5-")
            && path == dir.join("clone.sqlite")
            && path.canonicalize()? == path
            && path.metadata()?.nlink() == 1
            && root == Path::new(&env::var("CAMPAIGNREPO_ROOT")?)
            && root.canonicalize()? == root
            && root.is_dir()
            && Uuid::parse_str(&nonce)?.get_version_num() == 4
            && publication::file(&dir.join(".disposable"), 36)? == nonce.as_bytes()
            && env::var_os("CAMPAIGNREPO_READ_ONLY").is_none()
            && !dir.join("clone.sqlite.maintenance").try_exists()?
    );
    let db = Connection::open_with_flags(
        path,
        OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )?;
    db.execute_batch(
        "PRAGMA trusted_schema=OFF; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;",
    )?;
    ensure!(db.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))? == 2);
    ensure!(db.query_row("PRAGMA journal_mode", [], |r| r.get::<_, String>(0))? == "delete");
    Ok((db, root))
}
fn create(tx: &Transaction<'_>, root: &Path, user: i64, input: &Value) -> Result<(u16, Value)> {
    let name = input["name"].as_str().unwrap_or_default().trim();
    let game = input["gameType"].as_str().unwrap_or_default();
    let files = PACKS.get().unwrap().get(game).and_then(Value::as_object);
    if input["mode"] != "local"
        || input.as_object().map(|v| v.len()) != Some(3)
        || !(1..=200).contains(&name.encode_utf16().count())
        || files.is_none()
    {
        return Ok((400, json!({"error":"Invalid campaign settings."})));
    }
    let repo = Uuid::new_v4().to_string();
    let dir = root.join(&repo);
    fs::DirBuilder::new().mode(0o700).create(&dir)?;
    let mut dirs = std::collections::BTreeSet::new();
    for (key, data) in files.unwrap() {
        if key == "$starters" {
            continue;
        }
        ensure!(
            key.split('/')
                .all(|p| !matches!(p, "" | "." | "..") && !p.contains('\\'))
        );
        let path = dir.join(key);
        let parent = path.parent().unwrap();
        fs::DirBuilder::new()
            .recursive(true)
            .mode(0o700)
            .create(parent)?;
        dirs.extend(
            parent
                .ancestors()
                .take_while(|p| p.starts_with(root))
                .map(Path::to_owned),
        );
        let text = data.as_str().context("catalog")?;
        let rendered = match key.as_str() {
            "wiki/campaign.yaml" => {
                text.replace("\"CAMPAIGNREPO_M5_NAME\"", &serde_json::to_string(name)?)
            }
            "wiki/pages/getting-started.md" => text.replace(
                "name: Welcome to CAMPAIGNREPO_M5_NAME",
                &format!(
                    "name: {}",
                    serde_json::to_string(&format!("Welcome to {name}"))?
                ),
            ),
            "README.md" => text.replace("CAMPAIGNREPO_M5_NAME", name),
            _ => text.to_owned(),
        };
        let mut f = fs::OpenOptions::new()
            .create_new(true)
            .write(true)
            .mode(0o600)
            .open(path)?;
        f.write_all(rendered.as_bytes())?;
        f.sync_all()?;
    }
    for d in dirs.iter().rev() {
        fs::File::open(d)?.sync_all()?
    }
    tx.execute("INSERT INTO campaigns(userId,name,owner,repo,branch,gameType,storageBackend,localPath) VALUES(?,?,'local',?,'local',?,'local',?)",(user,name,&repo,game,dir.to_str().context("directory")?))?;
    let id = tx.last_insert_rowid();
    tx.execute(
        "INSERT INTO campaign_memberships(campaignId,userId,role) VALUES(?,?,'owner')",
        (id, user),
    )?;
    let created: String =
        tx.query_row("SELECT createdAt FROM campaigns WHERE id=?", [id], |r| {
            r.get(0)
        })?;
    Ok((
        200,
        json!({"campaign":{"id":id,"name":name,"userId":user,"owner":"local","repo":repo,"branch":"local","gameType":game,"storageBackend":"local","forkOf":null,"createdAt":created,"role":"owner"}}),
    ))
}

// This is the browser's authority, never a bind address or a relay destination.
fn preview_host(origin: &str) -> Result<std::net::SocketAddr> {
    let invalid = || anyhow::anyhow!("Invalid M5_PREVIEW_ORIGIN");
    let host = origin
        .strip_prefix("http://")
        .and_then(|s| s.parse::<std::net::SocketAddrV4>().ok())
        .ok_or_else(invalid)?;
    let [a, b, _, _] = host.ip().octets();
    if a != 100
        || !(64..=127).contains(&b)
        || host.port() < 1024
        || origin != format!("http://{host}")
    {
        return Err(invalid());
    }
    Ok(host.into())
}

pub fn configured_host() -> Result<Option<std::net::SocketAddr>> {
    let Some(origin) = env::var_os("M5_PREVIEW_ORIGIN") else {
        return Ok(None);
    };
    ensure!(enabled() && env::var("M5_PREVIEW").as_deref() == Ok("1"));
    preview_host(origin.to_str().context("Invalid M5_PREVIEW_ORIGIN")?).map(Some)
}

#[test]
fn preview_origin_is_one_canonical_shared_ipv4_endpoint() {
    assert_eq!(
        preview_host("http://100.64.0.1:13703").unwrap().to_string(),
        "100.64.0.1:13703"
    );
    for value in [
        "",
        "*",
        "http://0.0.0.0:13703",
        "http://100.63.255.255:13703",
        "http://100.128.0.1:13703",
        "https://100.64.0.1:13703",
        "http://100.64.0.1",
        "http://100.64.0.1:0",
        "http://100.64.0.1:013703",
        "http://user@100.64.0.1:13703",
        "http://100.64.0.1:13703/",
        "http://100.64.0.1:13703?x",
        "http://100.64.0.1:13703#x",
        "http://100.64.0.1:13703,localhost",
        "http://[::1]:13703",
    ] {
        assert!(preview_host(value).is_err());
    }
}

pub async fn serve(
    mut req: Request<Incoming>,
    host: std::net::SocketAddr,
    permit: tokio::sync::OwnedSemaphorePermit,
) -> Reply {
    let h = req.headers();
    let read_only = matches!(req.method().as_str(), "GET" | "HEAD");
    let exact = |name: &'static str, expected: &str| {
        let mut values = h.get_all(name).iter();
        values.next().is_some_and(|value| value == expected) && values.next().is_none()
    };
    if req.uri().authority().is_some()
        || !req.uri().path().starts_with('/')
        || !exact("host", &host.to_string())
        || ((!read_only || h.contains_key("origin")) && !exact("origin", &format!("http://{host}")))
        || h.keys().any(|key| {
            key == "forwarded" || key == "x-real-ip" || key.as_str().starts_with("x-forwarded-")
        })
    {
        return deny(403);
    }
    let body = if read_only {
        Value::Null
    } else {
        let empty_allowed = wiki::route(req.uri().path(), req.method().as_str())
            && (req.method() == hyper::Method::DELETE || req.uri().path().ends_with("/watch"));
        let json_type = h
            .get("content-type")
            .and_then(|v| v.to_str().ok())
            .is_some_and(|s| s.split(';').next() == Some("application/json"));
        let limit = if wiki::route(req.uri().path(), req.method().as_str()) {
            512 << 10
        } else {
            65536
        };
        let Ok(data) = Limited::new(req.body_mut(), limit).collect().await else {
            return deny(413);
        };
        let bytes = data.to_bytes();
        if empty_allowed && bytes.is_empty() {
            json!({})
        } else {
            if !json_type {
                return deny(415);
            }
            let Ok(v) = serde_json::from_slice::<Value>(&bytes) else {
                return deny(400);
            };
            if !v.is_object() {
                return deny(400);
            }
            v
        }
    };
    let mut response = tokio::task::spawn_blocking(move || {
        let _permit = permit;
        dispatch(req, body)
    })
    .await
    .ok()
    .and_then(Result::ok)
    .unwrap_or_else(|| deny(503));
    response.headers_mut().remove("x-campaignrepo-read-only");
    response
}

fn dispatch(req: Request<Incoming>, body: Value) -> Result<Reply> {
    let path = req.uri().path();
    let parts = path.split('/').collect::<Vec<_>>();
    let method = req.method().as_str();
    let get = matches!(method, "GET" | "HEAD");
    if get
        && matches!(
            parts.as_slice(),
            ["", "login" | "admin" | "change-password"]
                | ["", "invite", _]
                | ["", "campaigns", _, "admin"]
                | ["", "campaigns", _]
                | ["", "campaigns", _, "pages"]
        )
    {
        return asset("index.html");
    }
    let account = matches!(
        path,
        "/api/admin/users" | "/api/auth/login" | "/api/auth/logout" | "/api/auth/change-password"
    );
    let knowledge = wiki::route(path, method);
    if !account
        && !knowledge
        && !matches!(
            parts.as_slice(),
            ["", "api", "campaigns", _, "admin", "members" | "invites"]
                | ["", "api", "invites", _]
                | ["", "api", "m5", "session"]
        )
        && !(path == "/api/campaigns" && method == "POST")
    {
        return read(req);
    }
    let token = req
        .headers()
        .get("cookie")
        .and_then(|s| s.to_str().ok())
        .unwrap_or_default()
        .split(';')
        .find_map(|s| s.trim().strip_prefix("campaignrepo_session="))
        .unwrap_or_default();
    let (db, root) = fixture()?;
    if get {
        db.pragma_update(None, "query_only", true)?
    }
    let tx = Transaction::new_unchecked(
        &db,
        if get {
            TransactionBehavior::Deferred
        } else {
            TransactionBehavior::Immediate
        },
    )?;
    let (status, result, cookie) = if account {
        accounts::handle(&tx, path, method, token, &body)?
    } else {
        let Some((id,name,admin,forced))=tx.query_row("SELECT u.id,u.name,u.isAdmin,u.mustChangePassword FROM users u JOIN sessions s ON s.userId=u.id WHERE s.token=? AND s.expiresAt>CURRENT_TIMESTAMP AND u.disabled=0",[token],
            |r|Ok((r.get::<_,i64>(0)?,r.get::<_,String>(1)?,r.get::<_,bool>(2)?,r.get::<_,bool>(3)?))).optional()? else{return Ok(deny(401))};
        let (status, result) = match parts.as_slice() {
            ["", "api", "m5", "session"] if get => (
                200,
                json!({"user":{"id":id,"name":name,"isAdmin":admin,"mustChangePassword":forced},"gameTypes":PACKS.get().unwrap().keys().collect::<Vec<_>>()}),
            ),
            _ if forced => return Ok(deny(403)),
            _ if knowledge => return wiki::handle(&db, tx, &root, &req, id, &name, body),
            ["", "api", "campaigns"] => create(&tx, &root, id, &body)?,
            ["", "api", "campaigns", raw, "admin", "members"] => {
                let Some(cid) = positive(raw) else {
                    return Ok(deny(404));
                };
                members::handle(&tx, cid, method, id, &body)?
            }
            _ => invites::handle(&tx, path, method, id, &body)?,
        };
        (status, result, None)
    };
    if (200..300).contains(&status) {
        ensure!(
            get || !root
                .parent()
                .unwrap()
                .join("clone.sqlite.maintenance")
                .try_exists()?
        );
        tx.commit()?;
    }
    let mut response = json_response(status, result);
    if let Some(value) = cookie {
        let age = if value.is_empty() {
            response
                .headers_mut()
                .insert("clear-site-data", "\"cache\"".parse()?);
            0
        } else {
            2592000
        };
        response.headers_mut().insert(
            "set-cookie",
            format!("campaignrepo_session={value}; HttpOnly; Path=/; SameSite=Lax; Max-Age={age}")
                .parse()?,
        );
    }
    if status == 429 {
        response
            .headers_mut()
            .insert("retry-after", accounts::retry_after().into());
    }
    Ok(response)
}
