import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { cookies } from "next/headers";
import { getDb, getUserByApiToken, publicUser } from "@/lib/db";

const cookieName = "campaignrepo_session";

export async function currentUser() {
  const token = (await cookies()).get(cookieName)?.value;
  if (!token) return null;
  const row = getDb()
    .prepare("SELECT users.* FROM sessions JOIN users ON users.id = sessions.userId WHERE sessions.token = ? AND sessions.expiresAt > CURRENT_TIMESTAMP AND users.disabled = 0")
    .get(token);
  return publicUser(row);
}

export async function requireUser(options: { allowPasswordChange?: boolean } = {}) {
  const user = await currentUser();
  if (!user) throw new Error("Unauthorized");
  if (user.mustChangePassword && !options.allowPasswordChange) throw new Error("Password change required");
  return user;
}

export async function requireApiUser(req: Request) {
  const match = /^Bearer +([^\s]+)$/i.exec(req.headers.get("authorization") || "");
  const user = match && getUserByApiToken(match[1]);
  if (!user) throw new Error("Unauthorized");
  return user;
}

export async function createSession(userId: number) {
  const token = crypto.randomBytes(32).toString("hex");
  getDb()
    .prepare("INSERT INTO sessions (token, userId, expiresAt) VALUES (?, ?, datetime('now', '+30 days'))")
    .run(token, userId);
  (await cookies()).set(cookieName, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.APP_URL?.startsWith("https://") || process.env.SECURE_COOKIES === "true",
    path: "/",
    maxAge: 60 * 60 * 24 * 30
  });
}

export async function clearSession() {
  const token = (await cookies()).get(cookieName)?.value;
  if (token) getDb().prepare("DELETE FROM sessions WHERE token = ?").run(token);
  (await cookies()).delete(cookieName);
}

export async function hashPassword(password: string) {
  return bcrypt.hash(password, 12);
}

export async function verifyPassword(password: string, hash: string) {
  return bcrypt.compare(password, hash);
}
