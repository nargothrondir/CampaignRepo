// The default M3 reader never issues sessions or writes.
#[cfg(feature = "m5")]
mod access;
#[cfg(feature = "m5")]
mod accounts;
#[cfg(feature = "m5")]
mod invites;
#[cfg(feature = "m5")]
mod members;
#[cfg(feature = "m5")]
mod preferences;
#[cfg(feature = "m5")]
mod wiki;
#[cfg(feature = "m5")]
mod wiki_write;
use campaignrepo_reader::{Reply, board, deny, json_response, publication, reply};

use anyhow::{Result, ensure};

use hyper::{Request, body::Incoming, server::conn::http1, service::service_fn};
use hyper_util::rt::TokioIo;
use rusqlite::{Connection, OpenFlags, OptionalExtension};
use serde_json::json;
use std::{convert::Infallible, env, path::PathBuf, sync::Arc, time::Duration};
use tokio::{net::TcpListener, sync::Semaphore, time::timeout};

fn live_groups(db: &Connection, campaign: i64, viewer: i64) -> Result<Vec<String>> {
    let groups: String = db.query_row(
        "SELECT groups FROM campaign_memberships WHERE campaignId=? AND userId=?",
        (campaign, viewer),
        |r| r.get(0),
    )?;
    Ok(serde_json::from_str(&groups)?)
}
fn positive(s: &str) -> Option<i64> {
    let n = s.parse::<i64>().ok()?;
    (n > 0 && n <= 9007199254740991 && n.to_string() == s).then_some(n)
}
fn asset(file: &str) -> Result<Reply> {
    asset_at(&PathBuf::from(env::var("M3_DIST")?), file)
}

fn asset_at(dist: &std::path::Path, file: &str) -> Result<Reply> {
    let mime = match file {
        "index.html" => "text/html; charset=utf-8",
        "_app/version.json" => "application/json",
        "_app/boot.js" => "application/javascript",
        _ => {
            let allowed = file.strip_prefix("assets/").is_some_and(publication::safe)
                || file
                    .strip_prefix("_app/immutable/")
                    .is_some_and(|rest| rest.split('/').all(publication::safe));
            match file.rsplit_once('.') {
                Some((_, "js")) if allowed => "application/javascript",
                Some((_, "css")) if allowed => "text/css",
                _ => return Ok(deny(404)),
            }
        }
    };
    let bytes = match publication::file(&dist.join(file), 4 << 20) {
        Ok(bytes) => bytes,
        Err(_) if file != "index.html" => return Ok(deny(404)),
        Err(error) => return Err(error),
    };
    #[cfg(feature = "m5")]
    if file == "index.html" && access::enabled() {
        return Ok(reply(
            200,
            mime,
            String::from_utf8(bytes)?.replacen(
                "<title>",
                r#"<meta name="campaignrepo-mode" content="m5"><title>"#,
                1,
            ),
        ));
    }
    Ok(reply(200, mime, bytes))
}

fn read(req: Request<Incoming>) -> Result<Reply> {
    if !matches!(*req.method(), hyper::Method::GET | hyper::Method::HEAD) {
        return Ok(json_response(
            503,
            json!({"error":"Read-only maintenance","code":"READ_ONLY"}),
        ));
    }
    let raw = req.uri().path();
    if raw.len() > 4096
        || ["%2f", "%5c", "%25", "%00"]
            .iter()
            .any(|s| raw.to_ascii_lowercase().contains(s))
    {
        return Ok(deny(400));
    }
    let path = percent_encoding::percent_decode_str(raw).decode_utf8()?;
    let parts: Vec<_> = path.trim_start_matches('/').split('/').collect();
    if matches!(parts[0], "assets" | "_app") {
        return asset(path.trim_start_matches('/'));
    }
    let db_path = PathBuf::from(env::var("CAMPAIGNREPO_DB")?);
    // Reject WAL before SQLite can create sidecars on a writable fixture directory.
    use std::io::Read;
    let mut header = [0; 20];
    ensure!(db_path.canonicalize()? == db_path && db_path.is_file());
    std::fs::File::open(&db_path)?.read_exact(&mut header)?;
    ensure!(header[18..] == [1, 1]);
    for suffix in ["-wal", "-shm", "-journal"] {
        let mut path = db_path.as_os_str().to_owned();
        path.push(suffix);
        ensure!(!std::path::Path::new(&path).try_exists()?);
    }
    let mut db = Connection::open_with_flags(
        db_path,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )?;
    db.pragma_update(None, "query_only", true)?;
    db.pragma_update(None, "trusted_schema", false)?;
    let db = db.transaction()?;
    ensure!(db.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))? == 2);
    let cookie = req
        .headers()
        .get("cookie")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let token = cookie
        .split(';')
        .find_map(|item| item.trim().strip_prefix("campaignrepo_session="));
    let user = db
        .query_row(
            "SELECT u.id,u.mustChangePassword FROM sessions s JOIN users u ON s.userId=u.id
 WHERE s.token=? AND s.expiresAt>CURRENT_TIMESTAMP AND u.disabled=0",
            [token],
            |r| Ok((r.get::<_, i64>(0)?, r.get::<_, bool>(1)?)),
        )
        .optional()?;
    let Some((viewer, false)) = user else {
        let denied = user.is_some();
        if matches!(parts[0], "dashboard" | "campaigns" | "") {
            let mut response = reply(307, "text/plain", "");
            response.headers_mut().insert(
                "location",
                if denied { "/change-password" } else { "/login" }.parse()?,
            );
            return Ok(response);
        }
        return Ok(deny(if denied { 403 } else { 401 }));
    };
    if matches!(path.as_ref(), "/dashboard" | "/") {
        return asset("index.html");
    }
    if path == "/api/campaigns" {
        let mut stmt = db.prepare(
            "SELECT c.id,c.name,c.gameType,m.role,c.createdAt,c.storageBackend,
                    c.userId,c.owner,c.repo,c.branch,c.forkOf
             FROM campaigns c JOIN campaign_memberships m ON c.id=m.campaignId
             WHERE m.userId=? AND m.role IN ('player','gm','owner') ORDER BY c.createdAt DESC",
        )?;
        let campaigns = stmt
            .query_map([viewer], |r| {
                let role: String = r.get(3)?;
                let mut row = json!({
                    "id":r.get::<_,i64>(0)?, "name":r.get::<_,String>(1)?,
                    "gameType":r.get::<_,String>(2)?, "role":role,
                    "createdAt":r.get::<_,String>(4)?, "storageBackend":r.get::<_,String>(5)?,
                    "userId":0, "owner":"", "repo":"", "branch":""
                });
                if role != "player" {
                    row["userId"] = json!(r.get::<_, i64>(6)?);
                    for (i, key) in ["owner", "repo", "branch"].iter().enumerate() {
                        row[*key] = json!(r.get::<_, String>(7 + i)?)
                    }
                    row["forkOf"] = json!(r.get::<_, Option<String>>(10)?);
                }
                Ok(row)
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        return Ok(json_response(200, json!({"campaigns":campaigns})));
    }
    let query: std::collections::HashMap<_, _> =
        form_urlencoded::parse(req.uri().query().unwrap_or("").as_bytes()).collect();
    let search = path == "/api/search";
    let id = match parts.as_slice() {
        ["api", "search"] => query.get("campaignId").and_then(|s| positive(s)),
        ["api", "campaigns", id, ..] | ["campaign-media" | "campaigns", id, ..] => positive(id),
        _ => return Ok(deny(404)),
    };
    let Some(id) = id else {
        return Ok(if search {
            json_response(400, json!({"error":"Invalid campaign."}))
        } else {
            deny(404)
        });
    };
    let membership = db
        .query_row(
            "SELECT m.role,c.repo,c.name,c.localPath FROM campaign_memberships m
         JOIN campaigns c ON m.campaignId=c.id
         WHERE c.id=? AND m.userId=? AND c.storageBackend='local'
           AND m.role IN ('owner','gm','player')",
            (id, viewer),
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                ))
            },
        )
        .optional()?;
    let Some((role, repo, name, local_path)) = membership else {
        return Ok(if search {
            json_response(200, json!({"results":[],"mutedHidden":0}))
        } else {
            deny(404)
        });
    };
    if matches!(
        parts.as_slice(),
        ["campaigns", _, "investigation" | "graph"] | ["campaigns", _, "pages", _]
    ) {
        return asset("index.html");
    }
    let root = PathBuf::from(env::var("CAMPAIGNREPO_ROOT")?);
    ensure!(root.join(&repo) == PathBuf::from(local_path));
    let unsafe_snapshot: bool = db.query_row(
        "SELECT EXISTS(
            SELECT 1 FROM write_operations WHERE campaignId=?1 AND state!='applied'
            UNION ALL SELECT 1 FROM campaign_page_cache WHERE campaignId=?1 AND dirty=1
            UNION ALL SELECT 1 FROM page_conflicts WHERE campaignId=?1
        ) OR (SELECT count(*) FROM campaigns WHERE repo=?2 AND storageBackend='local') != 1",
        (id, &repo),
        |r| r.get(0),
    )?;
    ensure!(!unsafe_snapshot);
    // Shared board labels and media never use group secrets.
    let snapshot = if search || matches!(parts.as_slice(), ["api", "campaigns", _, "pages", _]) {
        publication::load_for(&root, &repo, id, &live_groups(&db, id, viewer)?)?
    } else {
        publication::load(&root, &repo, id)?
    };
    let player = role == "player";
    let preview = player || query.get("mode").is_some_and(|s| s == "player");
    Ok(match parts.as_slice() {
        ["api", "campaigns", _, "investigation"] => {
            let mut result =
                board::read(&db, id, viewer, &snapshot.ids).map_err(anyhow::Error::msg)?;
            result["nodes"] = json!(snapshot.nodes);
            json_response(200, result)
        }
        ["api", "campaigns", _, "pages", slug] if preview => {
            if let Some(page) = snapshot.pages.iter().find(|p| {
                p["slug"] == *slug
                    || (!player && snapshot.sources.get(*slug).is_some_and(|s| p["slug"] == *s))
            }) {
                json_response(200, json!({"page":page}))
            } else {
                deny(404)
            }
        }
        ["api", "search"] if preview => json_response(
            200,
            snapshot.search(id, &name, query.get("q").map_or("", |s| s.as_ref()))?,
        ),
        ["api", "campaigns", _, "media", files @ ..] | ["campaign-media", _, files @ ..] => {
            snapshot.media(files, player)
        }
        ["api", "campaigns", _, "export"] if role != "owner" => deny(403),
        ["api", "campaigns", _, "pages", _, "history"] if player => deny(403),
        _ => deny(404),
    })
}
#[tokio::main(worker_threads = 2)]
async fn main() -> Result<()> {
    ensure!(env::var("M3_SYNTHETIC")? == "1");
    #[cfg(feature = "m5")]
    access::start()?;
    let address = ("127.0.0.1", 0);
    #[cfg(feature = "m5")]
    let address = if access::enabled() && env::var("M5_PREVIEW").as_deref() == Ok("1") {
        ("127.0.0.4", 3703)
    } else {
        address
    };
    #[cfg(feature = "m5")]
    let configured_host = access::configured_host()?;
    let listener = TcpListener::bind(address).await?;
    #[cfg(feature = "m5")]
    let host = configured_host.unwrap_or(listener.local_addr()?);
    println!("{}", listener.local_addr()?);
    let workers = Arc::new(Semaphore::new(4));
    let sockets = Arc::new(Semaphore::new(32));
    loop {
        let permit = sockets.clone().acquire_owned().await?;
        let (stream, _) = listener.accept().await?;
        let workers = workers.clone();
        tokio::spawn(async move {
            let _permit = permit;
            let service = service_fn(move |req| {
                let workers = workers.clone();
                async move {
                    let permit = workers.acquire_owned().await.unwrap();
                    #[cfg(feature = "m5")]
                    if access::enabled() {
                        return Ok::<_, Infallible>(access::serve(req, host, permit).await);
                    }
                    let result = tokio::task::spawn_blocking(move || {
                        let _permit = permit;
                        read(req)
                    })
                    .await;
                    Ok::<_, Infallible>(match result {
                        Ok(Ok(r)) => r,
                        _ => deny(503),
                    })
                }
            });
            let _ = timeout(
                Duration::from_secs(15),
                http1::Builder::new()
                    .max_buf_size(32768)
                    .serve_connection(TokioIo::new(stream), service),
            )
            .await;
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{fs, os::unix::fs::symlink};

    #[test]
    fn static_build_files_are_scoped_and_served_with_strict_headers() -> Result<()> {
        let base = env::temp_dir().join(format!("reader-assets-{}", std::process::id()));
        fs::create_dir(&base)?;
        let dist = base.join("dist");
        for (file, mime) in [
            (
                "_app/immutable/entry/start.a-b.js",
                "application/javascript",
            ),
            ("_app/immutable/assets/0.a_b.css", "text/css"),
            ("_app/boot.js", "application/javascript"),
            ("_app/version.json", "application/json"),
            ("assets/index.js", "application/javascript"),
        ] {
            let path = dist.join(file);
            fs::create_dir_all(path.parent().unwrap())?;
            fs::write(path, "synthetic")?;
            let response = asset_at(&dist, file)?;
            assert_eq!(response.status(), 200);
            assert_eq!(response.headers()["content-type"], mime);
            assert_eq!(response.headers()["cache-control"], "private, no-store");
            assert_eq!(response.headers()["x-content-type-options"], "nosniff");
            assert_eq!(
                response.headers()["content-security-policy"],
                "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; object-src 'none'"
            );
        }
        for file in [
            "_app/immutable/entry/start.a-b.js.map",
            "_app/immutable/entry/.hidden.js",
            "_app/private.js",
            "assets/nested/index.js",
            "api/campaigns",
            "campaigns/1/pages/example",
        ] {
            let path = dist.join(file);
            fs::create_dir_all(path.parent().unwrap())?;
            fs::write(path, "synthetic")?;
            assert_eq!(asset_at(&dist, file)?.status(), 404, "{file}");
        }
        fs::write(base.join("outside.js"), "synthetic")?;
        symlink(&base, dist.join("_app/immutable/link"))?;
        for file in [
            "_app/immutable/link/outside.js",
            "_app/immutable/../boot.js",
            "_app/immutable/entry//start.a-b.js",
            "_app/immutable/missing.js",
        ] {
            assert_eq!(asset_at(&dist, file)?.status(), 404, "{file}");
        }
        fs::remove_dir_all(base)?;
        Ok(())
    }
}
