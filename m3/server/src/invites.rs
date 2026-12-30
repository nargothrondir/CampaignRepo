// M5 invite endpoints. The caller authenticates the viewer, enforces rotation,
// and commits the immediate transaction only after a successful response.
use anyhow::{Result, ensure};
use rusqlite::{OptionalExtension, Transaction, params};
use serde_json::{Value, json};
use uuid::Uuid;

type Reply = (u16, Value);
fn error(status: u16, message: &str) -> Reply {
    (status, json!({"error":message}))
}
fn missing() -> Reply {
    error(404, "Not found")
}
fn role(db: &Transaction<'_>, campaign: i64, user: i64) -> Result<Option<String>> {
    Ok(db
        .query_row(
            "SELECT role FROM campaign_memberships WHERE campaignId=? AND userId=?",
            (campaign, user),
            |r| r.get(0),
        )
        .optional()?)
}

fn listing(db: &Transaction<'_>, campaign: i64, manager: &str) -> Result<Reply> {
    let mut query=db.prepare(
        "SELECT i.id,i.token,i.role,i.createdBy,i.revokedAt,i.acceptedAt,i.acceptedBy,i.createdAt,u.name
         FROM campaign_invites i JOIN users u ON i.createdBy=u.id
         WHERE i.campaignId=? AND (i.role='player' OR ?='owner')
         ORDER BY i.createdAt DESC")?;
    let rows=query.query_map((campaign,manager),|r|Ok(json!({
        "id":r.get::<_,i64>(0)?, "campaignId":campaign, "token":r.get::<_,String>(1)?,
        "role":r.get::<_,String>(2)?, "createdBy":r.get::<_,i64>(3)?,
        "revokedAt":r.get::<_,Option<String>>(4)?, "acceptedAt":r.get::<_,Option<String>>(5)?,
        "acceptedBy":r.get::<_,Option<i64>>(6)?, "createdAt":r.get::<_,String>(7)?,
        "createdByName":r.get::<_,String>(8)?
    })))?.collect::<rusqlite::Result<Vec<_>>>()?;
    Ok((200, json!({"invites":rows})))
}

fn manage(
    db: &Transaction<'_>,
    campaign: i64,
    viewer: i64,
    method: &str,
    body: &Value,
) -> Result<Reply> {
    let manager = role(db, campaign, viewer)?;
    let manager = match manager.as_deref() {
        Some(r @ ("owner" | "gm")) => r,
        Some("player") => return Ok(error(403, "Request denied")),
        _ => return Ok(missing()),
    };
    match method {
        "GET" => {}
        "POST" => {
            let Some(grant @ ("gm" | "player")) = body["role"].as_str() else {
                return Ok(error(400, "Invalid input"));
            };
            if manager != "owner" && grant == "gm" {
                return Ok(error(400, "Forbidden"));
            }
            // Take only the random prefix of each UUID, before any version bits.
            let mut token = String::from("invite_");
            for _ in 0..4 {
                token.push_str(&Uuid::new_v4().simple().to_string()[..12]);
            }
            db.execute(
                "INSERT INTO campaign_invites(campaignId,token,role,createdBy) VALUES(?,?,?,?)",
                params![campaign, token, grant, viewer],
            )?;
        }
        "DELETE" => {
            let Some(id) = body["inviteId"].as_i64().filter(|v| *v > 0) else {
                return Ok(error(400, "Invalid input"));
            };
            db.execute(
                "UPDATE campaign_invites SET revokedAt=CURRENT_TIMESTAMP
          WHERE id=? AND campaignId=? AND acceptedAt IS NULL AND (role='player' OR ?='owner')",
                params![id, campaign, manager],
            )?;
        }
        _ => return Ok(error(405, "Request denied")),
    }
    listing(db, campaign, manager)
}

fn redeem(db: &Transaction<'_>, token: &str, viewer: i64, method: &str) -> Result<Reply> {
    const INACTIVE: &str = "Invite is no longer active.";
    if !matches!(method, "GET" | "POST") {
        return Ok(error(405, "Request denied"));
    }
    let invite=db.query_row(
        "SELECT i.id,i.campaignId,c.name,i.role,i.createdBy FROM campaign_invites i
         JOIN campaigns c ON i.campaignId=c.id WHERE i.token=? AND i.revokedAt IS NULL AND i.acceptedAt IS NULL
         AND i.role IN ('player','gm')",[token],
        |r|Ok((r.get::<_,i64>(0)?,r.get::<_,i64>(1)?,r.get::<_,String>(2)?,r.get::<_,String>(3)?,r.get::<_,i64>(4)?))
    ).optional()?;
    let Some((id, campaign, name, grant, issuer)) = invite else {
        return Ok(error(if method == "GET" { 404 } else { 400 }, INACTIVE));
    };
    let inactive = || error(if method == "GET" { 404 } else { 400 }, INACTIVE);
    if !db.query_row(
        "SELECT EXISTS(SELECT 1 FROM users WHERE id=? AND disabled=0 AND mustChangePassword=0)",
        [issuer],
        |r| r.get::<_, bool>(0),
    )? {
        return Ok(inactive());
    }
    let manager = role(db, campaign, issuer)?;
    if !(manager.as_deref() == Some("owner")
        || (manager.as_deref() == Some("gm") && grant == "player"))
    {
        return Ok(inactive());
    }
    if method == "GET" {
        return Ok((200, json!({"invite":{"campaignName":name,"role":grant}})));
    }
    let member = role(db, campaign, viewer)?;
    let allowed = match manager.as_deref() {
        Some("owner") => member.as_deref() != Some("owner"),
        Some("gm") => grant == "player" && !matches!(member.as_deref(), Some("owner" | "gm")),
        _ => false,
    };
    if !allowed {
        return Ok(error(400, "Forbidden"));
    }
    if member.is_some() {
        return Ok(error(400, "Already a member"));
    }
    db.execute(
        "INSERT INTO campaign_memberships(campaignId,userId,role) VALUES(?,?,?)",
        params![campaign, viewer, grant],
    )?;
    ensure!(
        db.execute(
            "UPDATE campaign_invites SET acceptedAt=CURRENT_TIMESTAMP,acceptedBy=?
        WHERE id=? AND campaignId=? AND acceptedAt IS NULL AND revokedAt IS NULL",
            params![viewer, id, campaign]
        )? == 1
    );
    Ok((200, json!({"campaignId":campaign})))
}

pub fn handle(
    db: &Transaction<'_>,
    path: &str,
    method: &str,
    viewer: i64,
    body: &Value,
) -> Result<Reply> {
    ensure!(!db.is_autocommit());
    match path.split('/').collect::<Vec<_>>().as_slice() {
        ["", "api", "campaigns", raw, "admin", "invites"] => {
            let Some(id) = raw
                .parse::<i64>()
                .ok()
                .filter(|v| (1..=9007199254740991).contains(v) && v.to_string() == *raw)
            else {
                return Ok(missing());
            };
            manage(db, id, viewer, method, body)
        }
        ["", "api", "invites", token] if !token.is_empty() => redeem(db, token, viewer, method),
        _ => Ok(missing()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn invitations_are_scoped_and_recheck_the_issuer() -> Result<()> {
        let mut db = rusqlite::Connection::open_in_memory()?;
        db.execute_batch("CREATE TABLE users(id INTEGER PRIMARY KEY,name TEXT,disabled INTEGER DEFAULT 0,mustChangePassword INTEGER DEFAULT 0);
        INSERT INTO users(id,name) VALUES(1,'Owner'),(2,'GM'),(3,'Player'),(4,'New');
        CREATE TABLE campaigns(id INTEGER PRIMARY KEY,name TEXT);
        INSERT INTO campaigns VALUES(1,'World'),(2,'Other');
        CREATE TABLE campaign_memberships(campaignId INTEGER,userId INTEGER,role TEXT,UNIQUE(campaignId,userId));
        INSERT INTO campaign_memberships VALUES(1,1,'owner'),(1,2,'gm'),(1,3,'player'),(2,4,'owner');
        CREATE TABLE campaign_invites(id INTEGER PRIMARY KEY,campaignId INTEGER,token TEXT UNIQUE,role TEXT,createdBy INTEGER,
            revokedAt TEXT,acceptedAt TEXT,acceptedBy INTEGER,createdAt TEXT DEFAULT CURRENT_TIMESTAMP);")?;
        let tx = db.transaction()?;
        let path = "/api/campaigns/1/admin/invites";
        let manage = |user, method: &str, body: Value| handle(&tx, path, method, user, &body);
        assert_eq!(manage(4, "GET", json!({}))?.0, 404);
        assert_eq!(manage(3, "GET", json!({}))?.0, 403);
        assert_eq!(manage(2, "POST", json!({"role":"gm"}))?.0, 400);
        let gm = manage(1, "POST", json!({"role":"gm"}))?.1["invites"][0].clone();
        let token = gm["token"].as_str().unwrap();
        assert_eq!(token.len(), 55);
        assert!(
            manage(2, "DELETE", json!({"inviteId":gm["id"]}))?.1["invites"]
                .as_array()
                .unwrap()
                .is_empty()
        );
        let link = format!("/api/invites/{token}");
        let redeem = |user, method: &str| handle(&tx, &link, method, user, &Value::Null);
        assert_eq!(
            redeem(4, "GET")?.1,
            json!({"invite":{"campaignName":"World","role":"gm"}})
        );
        assert_eq!(redeem(3, "POST")?.1["error"], "Already a member");
        tx.execute("UPDATE users SET disabled=1 WHERE id=1", [])?;
        assert_eq!(redeem(4, "GET")?.0, 404);
        assert_eq!(redeem(4, "POST")?.0, 400);
        tx.execute("UPDATE users SET disabled=0 WHERE id=1", [])?;
        tx.execute(
            "UPDATE campaign_memberships SET role='gm' WHERE userId=1",
            [],
        )?;
        assert_eq!(redeem(4, "GET")?.0, 404);
        assert_eq!(redeem(4, "POST")?.0, 400);
        tx.execute(
            "UPDATE campaign_memberships SET role='owner' WHERE userId=1",
            [],
        )?;
        assert_eq!(redeem(4, "POST")?.1, json!({"campaignId":1}));
        assert_eq!(role(&tx, 1, 4)?.as_deref(), Some("gm"));
        assert_eq!(role(&tx, 2, 4)?.as_deref(), Some("owner"));
        assert_eq!(redeem(4, "GET")?.0, 404);
        assert_eq!(redeem(4, "POST")?.0, 400);
        assert_eq!(redeem(4, "GET")?.0, 404);
        let player = manage(2, "POST", json!({"role":"player"}))?.1["invites"][0].clone();
        manage(2, "DELETE", json!({"inviteId":player["id"]}))?;
        assert_eq!(
            redeem_invite(&tx, player["token"].as_str().unwrap(), 3, "GET")?.0,
            404
        );
        Ok(())
    }
    use super::redeem as redeem_invite;
}
