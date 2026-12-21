// The caller authenticates the viewer and starts an immediate transaction for writes.
use anyhow::{Result, ensure};
use rusqlite::{OptionalExtension, Transaction};
use serde_json::{Value, json};

fn error(status: u16, text: &str) -> (u16, Value) {
    (status, json!({"error":text}))
}

fn role(db: &Transaction<'_>, id: i64, user: i64) -> Result<Option<String>> {
    Ok(db
        .query_row(
            "SELECT role FROM campaign_memberships WHERE campaignId=? AND userId=?",
            (id, user),
            |r| r.get(0),
        )
        .optional()?)
}

fn list(db: &Transaction<'_>, id: i64) -> Result<Vec<Value>> {
    let mut stmt = db.prepare(
        "SELECT m.id,m.userId,m.role,m.createdAt,m.groups,u.email,u.name
 FROM campaign_memberships m JOIN users u ON u.id=m.userId WHERE m.campaignId=?
 ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'gm' THEN 1 ELSE 2 END,u.name",
    )?;
    Ok(stmt.query_map([id], |r| Ok(json!({
 "id":r.get::<_,i64>(0)?, "campaignId":id, "userId":r.get::<_,i64>(1)?,
 "role":r.get::<_,String>(2)?, "createdAt":r.get::<_,String>(3)?,
 "groups":r.get::<_,String>(4)?, "email":r.get::<_,String>(5)?, "name":r.get::<_,String>(6)?
 })))?.collect::<rusqlite::Result<_>>()?)
}

fn remove(db: &Transaction<'_>, id: i64, user: i64) -> Result<()> {
    for table in [
        "api_tokens",
        "notifications",
        "page_watches",
        "campaign_memberships",
    ] {
        db.execute(
            &format!("DELETE FROM {table} WHERE campaignId=? AND userId=?"),
            (id, user),
        )?;
    }
    db.execute("UPDATE campaign_invites SET revokedAt=CURRENT_TIMESTAMP WHERE campaignId=? AND createdBy=?",(id,user))?;
    Ok(())
}

fn transfer(db: &Transaction<'_>, id: i64, user: i64) -> Result<()> {
    ensure!(
        db.execute(
            "UPDATE campaign_memberships SET role='gm' WHERE campaignId=? AND role='owner'",
            [id]
        )? == 1
    );
    ensure!(
        db.execute(
            "UPDATE campaign_memberships SET role='owner' WHERE campaignId=? AND userId=?",
            (id, user)
        )? == 1
    );
    ensure!(db.execute("UPDATE campaigns SET userId=? WHERE id=?", (user, id))? == 1);
    Ok(())
}

pub fn handle(
    db: &Transaction<'_>,
    id: i64,
    method: &str,
    viewer: i64,
    body: &Value,
) -> Result<(u16, Value)> {
    let actor = role(db, id, viewer)?;
    let owner = match actor.as_deref() {
        None => return Ok(error(404, "Not found")),
        Some("owner") => true,
        Some("gm") => false,
        _ => return Ok(error(403, "Forbidden")),
    };
    if method == "GET" {
        let campaign=db.query_row("SELECT userId,name,owner,repo,branch,gameType,storageBackend,forkOf,createdAt FROM campaigns WHERE id=?",[id],|r|Ok(json!({
 "id":id,"userId":r.get::<_,i64>(0)?,"name":r.get::<_,String>(1)?,
 "owner":r.get::<_,String>(2)?,"repo":r.get::<_,String>(3)?,
 "branch":r.get::<_,String>(4)?,"gameType":r.get::<_,String>(5)?,
 "storageBackend":r.get::<_,String>(6)?,"forkOf":r.get::<_,Option<String>>(7)?,
 "createdAt":r.get::<_,String>(8)?,"role":actor
 })))?;
        return Ok((200, json!({"campaign":campaign,"members":list(db,id)?})));
    }
    let invalid = error(400, "Invalid input");
    let target = match method {
        "POST" => {
            if body["createAccount"] == true {
                return Ok(error(403, "Operator admission required"));
            }
            let Some(email) = body["email"].as_str() else {
                return Ok(invalid);
            };
            if !email.contains('@')
                || body.get("createAccount").is_some_and(|v| !v.is_boolean())
                || body
                    .get("name")
                    .is_some_and(|v| v.as_str().is_none_or(|s| s.trim().is_empty()))
            {
                return Ok(invalid);
            }
            let Some(user) = db
                .query_row(
                    "SELECT id FROM users WHERE lower(email)=lower(?) AND disabled=0",
                    [email],
                    |r| r.get::<_, i64>(0),
                )
                .optional()?
            else {
                return Ok(error(400, "No active account exists for that email."));
            };
            user
        }
        "PATCH" | "DELETE" => {
            let Some(user) = body["userId"]
                .as_i64()
                .filter(|n| (1..=9007199254740991).contains(n))
            else {
                return Ok(invalid);
            };
            user
        }
        _ => return Ok(error(405, "Method not allowed")),
    };
    let current = role(db, id, target)?;
    let next = body["role"].as_str();
    if method == "PATCH" && body.get("groups").is_some() && body.get("role").is_some() {
        return Ok(error(400, "Update groups separately."));
    }
    if method == "PATCH" && next == Some("owner") {
        if !owner {
            return Ok(error(403, "Only the current owner can transfer ownership."));
        }
        if current.is_none() {
            return Ok(error(
                400,
                "The new owner must already be a member of the campaign.",
            ));
        }
        if !db.query_row(
            "SELECT EXISTS(SELECT 1 FROM users WHERE id=? AND disabled=0)",
            [target],
            |r| r.get::<_, bool>(0),
        )? {
            return Ok(error(400, "The new owner must be active."));
        }
        transfer(db, id, target)?;
    } else {
        if current.as_deref() == Some("owner")
            || (!owner && (current.as_deref() == Some("gm") || next == Some("gm")))
        {
            return Ok(error(400, "Forbidden"));
        }
        match method {
            "DELETE" => remove(db, id, target)?,
            "PATCH" if body.get("groups").is_some() => {
                let Some(groups) = body["groups"]
                    .as_array()
                    .filter(|g| g.iter().all(Value::is_string))
                else {
                    return Ok(invalid);
                };
                let Some(expected) = body["expectedGroups"].as_str() else {
                    return Ok(invalid);
                };
                if db.execute(
                    "UPDATE campaign_memberships SET groups=? WHERE campaignId=? AND userId=? AND groups=?",
                    (serde_json::to_string(groups)?, id, target,expected),
                )?!=1 {return Ok(error(409,"Membership changed. Reload and retry."))}
            }
            "POST" | "PATCH" => {
                let Some(new_role @ ("gm" | "player")) = next else {
                    return Ok(invalid);
                };
                if method == "POST" {
                    if current.is_some() {
                        return Ok(error(400, "Already a member"));
                    }
                    db.execute(
                        "INSERT INTO campaign_memberships(campaignId,userId,role) VALUES(?,?,?)",
                        (id, target, new_role),
                    )?;
                } else {
                    db.execute(
                        "UPDATE campaign_memberships SET role=? WHERE campaignId=? AND userId=?",
                        (new_role, id, target),
                    )?;
                }
            }
            _ => return Ok(invalid),
        }
    }
    Ok((200, json!({"ok":true,"members":list(db,id)?})))
}
