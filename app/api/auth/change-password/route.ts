import { NextResponse } from "next/server";
import { z } from "zod";
import { hashPassword, verifyPassword, requireUser, createSession } from "@/lib/auth";
import { getDb } from "@/lib/db";

export const dynamic = "force-dynamic";

const schema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(12).refine(value => Buffer.byteLength(value) <= 72)
});

export async function POST(req: Request) {
  const user = await requireUser({ allowPasswordChange: true });
  const result = schema.safeParse(await req.json().catch(() => null));
  if (!result.success) return NextResponse.json({error:"Use at least 12 characters and at most 72 UTF-8 bytes."}, {status:400});
  const input = result.data;
  const row = getDb().prepare("SELECT passwordHash FROM users WHERE id = ?").get(user.id) as { passwordHash: string } | undefined;
  if (!row || !(await verifyPassword(input.currentPassword, row.passwordHash))) {
    return NextResponse.json({ error: "Current password is incorrect." }, { status: 401 });
  }
  if (input.newPassword === input.currentPassword) {
    return NextResponse.json({error:"Choose a different password."}, {status:400});
  }
  const hash = await hashPassword(input.newPassword);
  const db = getDb();
  const updated = db.transaction(() => {
    const { changes } = db.prepare("UPDATE users SET passwordHash=?, mustChangePassword=0 WHERE id=? AND passwordHash=? AND disabled=0")
      .run(hash, user.id, row.passwordHash);
    if (!changes) return false;
    db.prepare("DELETE FROM sessions WHERE userId=?").run(user.id);
    db.prepare("DELETE FROM api_tokens WHERE userId=?").run(user.id);
    return true;
  })();
  if (!updated) return NextResponse.json({error:"Sign in again"}, {status:409});
  await createSession(user.id);
  return NextResponse.json({ok:true});
}
