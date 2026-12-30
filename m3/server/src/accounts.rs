// M5 synthetic, single-process auth. The caller owns the immediate transaction
// and must commit it before exposing a session cookie or temporary password.
use anyhow::{Result, ensure};
use rusqlite::{OptionalExtension, Transaction, params};
use serde_json::{Value, json};
use std::{
    cell::Cell,
    collections::HashMap,
    sync::{LazyLock, Mutex},
    time::{Duration, Instant},
};
use uuid::Uuid;

type Reply = (u16, Value, Option<String>);
fn error(status: u16, text: &str) -> Reply {
    (status, json!({"error":text}), None)
}
fn invalid() -> Reply {
    error(400, "Invalid input")
}
fn field<'a>(v: &'a Value, key: &str) -> &'a str {
    v[key].as_str().unwrap_or_default()
}
fn verify(password: &str, encoded: &str) -> bool {
    bcrypt::verify(password, encoded).unwrap_or(false)
}
fn new_session(db: &Transaction<'_>, user: i64) -> Result<String> {
    let token = format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple());
    db.execute(
        "INSERT INTO sessions(token,userId,expiresAt) VALUES(?,?,datetime('now','+30 days'))",
        (&token, user),
    )?;
    Ok(token)
}
fn revoke(db: &Transaction<'_>, id: i64) -> Result<()> {
    db.execute("DELETE FROM sessions WHERE userId=?", [id])?;
    db.execute("DELETE FROM api_tokens WHERE userId=?", [id])?;
    Ok(())
}

// The listener is loopback only. Do not accept forwarded address headers.
const WINDOW: Duration = Duration::from_secs(900);
#[derive(Default)]
struct Attempts(HashMap<String, (Instant, u8)>);
static ATTEMPTS: LazyLock<Mutex<Attempts>> = LazyLock::new(Default::default);
thread_local! {static RETRY:Cell<u64>=const{Cell::new(0)};}
pub fn retry_after() -> u64 {
    RETRY.get()
}

impl Attempts {
    fn wait(&mut self, keys: &[String; 2], now: Instant) -> u64 {
        self.0.retain(|_, (at, _)| now.duration_since(*at) < WINDOW);
        keys.iter()
            .filter_map(|key| self.0.get(key))
            .filter(|(_, n)| *n >= 20)
            .map(|(at, _)| WINDOW.as_secs() - now.duration_since(*at).as_secs())
            .max()
            .unwrap_or(0)
    }
    fn fail(&mut self, keys: &[String; 2], now: Instant) {
        for key in keys {
            let (start, n) = self.0.entry(key.clone()).or_insert((now, 0));
            *n += 1;
            if *n == 20 {
                *start = now
            }
        }
    }
}

fn login(db: &Transaction<'_>, body: &Value) -> Result<Reply> {
    let login = field(body, "login").trim();
    let password = field(body, "password");
    if !(1..=254).contains(&login.encode_utf16().count()) || password.is_empty() {
        return Ok(invalid());
    }
    let login = login.to_lowercase();
    let keys = [format!("login:{login}"), "ip:local".to_owned()];
    let mut attempts = ATTEMPTS
        .lock()
        .map_err(|_| anyhow::anyhow!("login unavailable"))?;
    let wait = attempts.wait(&keys, Instant::now());
    if wait > 0 || attempts.0.len() >= 10000 {
        let delay = wait.max(1);
        RETRY.set(delay);
        let minutes = delay.div_ceil(60);
        let plural = if minutes == 1 { "" } else { "s" };
        return Ok(error(
            429,
            &format!("Too many sign-in attempts. Try again in about {minutes} minute{plural}."),
        ));
    }
    let row=db.query_row("SELECT id,passwordHash,disabled,mustChangePassword FROM users WHERE lower(email)=?1 OR lower(name)=?1",[&login],
        |r|Ok((r.get::<_,i64>(0)?,r.get::<_,String>(1)?,r.get::<_,bool>(2)?,r.get::<_,bool>(3)?))).optional()?;
    if let Some((id, hash, false, rotate)) = row
        && verify(password, &hash)
    {
        let token = new_session(db, id)?;
        for key in keys {
            attempts.0.remove(&key);
        }
        return Ok((
            200,
            json!({"ok":true,"mustChangePassword":rotate}),
            Some(token),
        ));
    }
    attempts.fail(&keys, Instant::now());
    Ok(error(401, "Invalid email or password."))
}

fn rotate(db: &Transaction<'_>, id: i64, body: &Value) -> Result<Reply> {
    let current = field(body, "currentPassword");
    let new = field(body, "newPassword");
    if current.is_empty() || new.encode_utf16().count() < 12 || new.len() > 72 {
        return Ok(error(
            400,
            "Use at least 12 characters and at most 72 UTF-8 bytes.",
        ));
    }
    let hash: String = db.query_row("SELECT passwordHash FROM users WHERE id=?", [id], |r| {
        r.get(0)
    })?;
    if !verify(current, &hash) {
        return Ok(error(401, "Current password is incorrect."));
    }
    if new == current {
        return Ok(error(400, "Choose a different password."));
    }
    let changed=db.execute("UPDATE users SET passwordHash=?,mustChangePassword=0 WHERE id=? AND passwordHash=? AND disabled=0",
        params![bcrypt::hash(new,12)?,id,hash])?;
    if changed != 1 {
        return Ok(error(409, "Sign in again"));
    }
    revoke(db, id)?;
    Ok((200, json!({"ok":true}), Some(new_session(db, id)?)))
}

fn users(db: &Transaction<'_>, temporary: Option<String>) -> Result<Reply> {
    let mut stmt=db.prepare("SELECT id,name,email,isAdmin,disabled,createdAt,mustChangePassword FROM users ORDER BY createdAt DESC,id ASC")?;
    let rows=stmt.query_map([],|r|Ok(json!({
        "id":r.get::<_,i64>(0)?, "name":r.get::<_,String>(1)?, "email":r.get::<_,String>(2)?,
        "isAdmin":r.get::<_,i64>(3)?, "disabled":r.get::<_,i64>(4)?,
        "createdAt":r.get::<_,String>(5)?, "mustChangePassword":r.get::<_,i64>(6)?
    })))?.collect::<rusqlite::Result<Vec<_>>>()?;
    let mut result = json!({"users":rows});
    if let Some(value) = temporary {
        result["temporaryPassword"] = json!(value)
    }
    Ok((200, result, None))
}
static EMAIL: LazyLock<regex::Regex> = LazyLock::new(|| {
    regex::Regex::new(r"(?i-u)^[a-z0-9_+'-][a-z0-9_.'+-]*@(?:[a-z0-9][a-z0-9-]*\.)+[a-z]{2,}$")
        .unwrap()
});
fn identity(body: &Value) -> Option<(String, &str)> {
    let email = field(body, "email");
    let name = field(body, "name").trim();
    (EMAIL.is_match(email) && !email.contains("..") && !email.contains(".@") && !name.is_empty())
        .then(|| (email.to_lowercase(), name))
}
fn temporary() -> String {
    format!("cr-{}", Uuid::new_v4().simple())
}

fn admin(db: &Transaction<'_>, actor: i64, method: &str, body: &Value) -> Result<Reply> {
    if method == "GET" {
        return users(db, None);
    }
    if method == "POST" {
        let Some((email, name)) = identity(body) else {
            return Ok(invalid());
        };
        if body.get("isAdmin").is_some_and(|v| !v.is_boolean()) {
            return Ok(invalid());
        }
        if db.query_row(
            "SELECT EXISTS(SELECT 1 FROM users WHERE lower(email)=?)",
            [&email],
            |r| r.get(0),
        )? {
            return Ok(error(400, "An account with that email already exists."));
        }
        let pass = temporary();
        db.execute("INSERT INTO users(email,name,passwordHash,mustChangePassword,isAdmin,disabled) VALUES(?,?,?,1,?,0)",
            params![email,name,bcrypt::hash(&pass,12)?,body["isAdmin"]==true])?;
        return users(db, Some(pass));
    }
    if method != "PATCH" {
        return Ok(error(405, "Request denied"));
    }
    let Some(id) = body["userId"].as_i64().filter(|n| *n > 0) else {
        return Ok(invalid());
    };
    let action = field(body, "action");
    if action == "set-campaign-membership" {
        return Ok(error(403, "Manage membership within a campaign."));
    }
    if !db.query_row("SELECT EXISTS(SELECT 1 FROM users WHERE id=?)", [id], |r| {
        r.get::<_, bool>(0)
    })? {
        return Ok(error(400, "User not found."));
    }
    match action {
        "reset-password" => {
            let pass = temporary();
            db.execute(
                "UPDATE users SET passwordHash=?,mustChangePassword=1 WHERE id=?",
                (bcrypt::hash(&pass, 12)?, id),
            )?;
            revoke(db, id)?;
            return users(db, Some(pass));
        }
        "set-disabled" => {
            let Some(disabled) = body["disabled"].as_bool() else {
                return Ok(invalid());
            };
            if id == actor && disabled {
                return Ok(error(400, "You cannot disable your own account."));
            }
            db.execute("UPDATE users SET disabled=? WHERE id=?", (disabled, id))?;
            if disabled {
                revoke(db, id)?;
            }
        }
        "set-admin" => {
            let Some(grant) = body["isAdmin"].as_bool() else {
                return Ok(invalid());
            };
            if id == actor && !grant {
                return Ok(error(
                    400,
                    "You cannot remove your own global admin access.",
                ));
            }
            db.execute("UPDATE users SET isAdmin=? WHERE id=?", (grant, id))?;
        }
        "update-identity" => {
            let Some((email, name)) = identity(body) else {
                return Ok(invalid());
            };
            if db.query_row(
                "SELECT EXISTS(SELECT 1 FROM users WHERE lower(email)=? AND id!=?)",
                (&email, id),
                |r| r.get::<_, bool>(0),
            )? {
                return Ok(error(400, "Another user already has that email."));
            }
            db.execute(
                "UPDATE users SET email=?,name=? WHERE id=?",
                (email, name, id),
            )?;
        }
        _ => return Ok(invalid()),
    }
    users(db, None)
}

pub fn handle(
    db: &Transaction<'_>,
    path: &str,
    method: &str,
    token: &str,
    body: &Value,
) -> Result<Reply> {
    RETRY.set(0);
    ensure!(!db.is_autocommit());
    match (method, path) {
        ("POST", "/api/auth/login") => return login(db, body),
        ("POST", "/api/auth/logout") => {
            db.execute("DELETE FROM sessions WHERE token=?", [token])?;
            return Ok((200, json!({"ok":true}), Some(String::new())));
        }
        _ => {}
    }
    let user=db.query_row("SELECT u.id,u.isAdmin,u.mustChangePassword FROM users u JOIN sessions s ON s.userId=u.id
        WHERE s.token=? AND s.expiresAt>CURRENT_TIMESTAMP AND u.disabled=0",[token],
        |r|Ok((r.get::<_,i64>(0)?,r.get::<_,bool>(1)?,r.get::<_,bool>(2)?))).optional()?;
    let Some((id, administrator, forced)) = user else {
        return Ok(error(401, "Request denied"));
    };
    if path == "/api/auth/change-password" && method == "POST" {
        return rotate(db, id, body);
    }
    if forced || !administrator {
        return Ok(error(403, "Request denied"));
    }
    if path == "/api/admin/users" {
        return admin(db, id, method, body);
    }
    Ok(error(404, "Not found"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lockout_expires_for_both_keys() {
        let mut attempts = Attempts::default();
        let now = Instant::now();
        let keys = ["login:test".to_string(), "ip:local".to_string()];
        for _ in 0..20 {
            assert_eq!(attempts.wait(&keys, now), 0);
            attempts.fail(&keys, now);
        }
        assert_eq!(
            attempts.wait(&["login:test".into(), "other".into()], now),
            900
        );
        assert_eq!(
            attempts.wait(&["login:other".into(), "ip:local".into()], now),
            900
        );
        assert_eq!(attempts.wait(&keys, now + WINDOW), 0);
    }

    #[test]
    fn live_rights_and_revocation() -> Result<()> {
        let mut db = rusqlite::Connection::open_in_memory()?;
        db.execute_batch("CREATE TABLE users(id INTEGER PRIMARY KEY,email TEXT,name TEXT,passwordHash TEXT,isAdmin INTEGER,disabled INTEGER,mustChangePassword INTEGER,createdAt TEXT DEFAULT CURRENT_TIMESTAMP);
     CREATE TABLE sessions(token TEXT PRIMARY KEY,userId INTEGER,expiresAt TEXT);
     CREATE TABLE api_tokens(userId INTEGER);
     INSERT INTO users(id,email,name,passwordHash,isAdmin,disabled,mustChangePassword) VALUES(1,'a@example.test','admin','x',1,0,0),(2,'b@example.test','user','x',0,0,0);
     INSERT INTO sessions VALUES('admin',1,'2099'),('user',2,'2099'),('old',1,'2000');
     INSERT INTO api_tokens VALUES(2);")?;
        let tx = db.transaction()?;
        let path = "/api/admin/users";
        let api = |method: &str, token: &str, body: Value| handle(&tx, path, method, token, &body);
        assert_eq!(api("GET", "old", json!({}))?.0, 401);
        assert_eq!(api("GET", "user", json!({}))?.0, 403);
        assert!(
            api("GET", "admin", json!({}))?.1["users"][0]
                .get("passwordHash")
                .is_none()
        );
        assert_eq!(
            api(
                "PATCH",
                "admin",
                json!({"action":"set-admin","userId":1,"isAdmin":false})
            )?
            .0,
            400
        );
        assert_eq!(
            api(
                "PATCH",
                "admin",
                json!({"action":"set-disabled","userId":1,"disabled":true})
            )?
            .0,
            400
        );
        assert_eq!(
            api(
                "PATCH",
                "admin",
                json!({"action":"set-campaign-membership","userId":2})
            )?
            .0,
            403
        );
        assert_eq!(
            api(
                "PATCH",
                "admin",
                json!({"action":"set-admin","userId":2,"isAdmin":true})
            )?
            .0,
            200
        );
        assert_eq!(api("GET", "user", json!({}))?.0, 200);
        tx.execute("UPDATE users SET mustChangePassword=1 WHERE id=2", [])?;
        assert_eq!(api("GET", "user", json!({}))?.0, 403);
        assert_eq!(
            api(
                "PATCH",
                "admin",
                json!({"action":"set-disabled","userId":2,"disabled":true})
            )?
            .0,
            200
        );
        assert_eq!(api("GET", "user", json!({}))?.0, 401);
        assert_eq!(
            tx.query_row("SELECT count(*) FROM api_tokens", [], |r| r
                .get::<_, i64>(0))?,
            0
        );
        assert_eq!(
            api(
                "POST",
                "admin",
                json!({"name":"x","email":"A@example.test"})
            )?
            .0,
            400
        );
        assert_eq!(
            api("POST", "admin", json!({"name":"x","email":"bad"}))?.0,
            400
        );
        Ok(())
    }
}
