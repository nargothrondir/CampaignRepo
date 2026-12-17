import { describe, it, expect, beforeAll } from "vitest";
import { hashPassword, verifyPassword, requireApiUser } from "@/lib/auth";
import { getDb, createApiToken, resetUserPassword, setUserDisabled, revokeApiToken } from "@/lib/db";

let userId: number;
let token: string;

beforeAll(() => {
  const db = getDb();
  userId = Number(db.prepare("INSERT INTO users (email, name, passwordHash) VALUES (?, ?, ?)").run("api@test", "API", "x").lastInsertRowid);
  const id = Number(db.prepare("INSERT INTO campaigns(userId,name,owner,repo,gameType) VALUES (?,?,?,?,?)").run(userId,"Token","a","token","Custom").lastInsertRowid);
  db.prepare("INSERT INTO campaign_memberships(campaignId,userId,role) VALUES (?,?,'player')").run(id,userId);
  expect(() => createApiToken(userId,"invalid",id,"write")).toThrow("Forbidden");
  token = createApiToken(userId, "test client", id).token;
});

describe("password hashing", () => {
  it("verifies correct passwords and rejects wrong ones", async () => {
    const hash = await hashPassword("correct horse");
    expect(await verifyPassword("correct horse", hash)).toBe(true);
    expect(await verifyPassword("wrong", hash)).toBe(false);
  });
});

describe("requireApiUser bearer auth", () => {
  it("authenticates a valid bearer token", async () => {
    const req = new Request("http://localhost/api/mcp", { headers: { Authorization: `Bearer ${token}` } });
    const user = await requireApiUser(req);
    expect(user.id).toBe(userId);
  });

  it("rejects an invalid bearer token", async () => {
    const req = new Request("http://localhost/api/mcp", { headers: { Authorization: "Bearer crepo_nope" } });
    await expect(requireApiUser(req)).rejects.toThrow("Unauthorized");
  });

  it("rejects a token via ?token= query param", async () => {
    const req = new Request(`http://localhost/api/mcp?token=${token}`);
    await expect(requireApiUser(req)).rejects.toThrow("Unauthorized");
  });

  it("rejects bearer tokens for disabled users", async () => {
    getDb().prepare("UPDATE users SET disabled = 1 WHERE id = ?").run(userId);
    const req = new Request("http://localhost/api/mcp", { headers: { Authorization: `Bearer ${token}` } });
    await expect(requireApiUser(req)).rejects.toThrow("Unauthorized");
    getDb().prepare("UPDATE users SET disabled = 0 WHERE id = ?").run(userId);
  });
});

it("rejects expired, revoked and no-longer-authorized tokens", async () => {
  const db = getDb();
  const request = (secret:string) => new Request("http://localhost/api/mcp",{headers:{Authorization:"Bearer "+secret}});
  const grant = await requireApiUser(request(token));
  expect(grant.scope).toBe("read");
  const expiring = createApiToken(userId,"expire",grant.campaignId);
  db.prepare("UPDATE api_tokens SET expiresAt=CURRENT_TIMESTAMP WHERE id=?").run(expiring.id);
  await expect(requireApiUser(request(expiring.token))).rejects.toThrow("Unauthorized");
  const revoked = createApiToken(userId,"revoke",grant.campaignId);
  revokeApiToken(userId,revoked.id);
  await expect(requireApiUser(request(revoked.token))).rejects.toThrow("Unauthorized");
  db.prepare("DELETE FROM campaign_memberships WHERE userId=?").run(userId);
  await expect(requireApiUser(request(token))).rejects.toThrow("Unauthorized");
  db.prepare("INSERT INTO campaign_memberships(campaignId,userId,role) VALUES (?,?,'player')").run(grant.campaignId,userId);
});

it("rolls back password reset or disable if credential revocation fails", () => {
  const db = getDb();
  db.prepare("INSERT INTO sessions(token, userId, expiresAt) VALUES ('local-test',?,datetime('now','+1 hour'))").run(userId);
  db.exec("CREATE TEMP TRIGGER fail_revoke BEFORE DELETE ON api_tokens BEGIN SELECT RAISE(ABORT, 'interrupted'); END");
  try {
    expect(() => resetUserPassword(userId,"new")).toThrow("interrupted");
    expect(() => setUserDisabled(999,userId,true)).toThrow("interrupted");
    expect(db.prepare("SELECT disabled,passwordHash FROM users WHERE id=?").get(userId)).toEqual({disabled:0,passwordHash:"x"});
    expect(db.prepare("SELECT 1 FROM sessions WHERE userId=?").get(userId)).toBeDefined();
  } finally { db.exec("DROP TRIGGER fail_revoke"); }
  setUserDisabled(999,userId,true);
  setUserDisabled(999,userId,false);
  expect(db.prepare("SELECT 1 FROM sessions WHERE userId=?").get(userId)).toBeUndefined();
  expect(db.prepare("SELECT 1 FROM api_tokens WHERE userId=?").get(userId)).toBeUndefined();
});
