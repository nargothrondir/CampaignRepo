import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { createApiToken, listApiTokens, revokeApiToken } from "@/lib/db";

export const dynamic = "force-dynamic";

const createSchema = z.object({ name: z.string().max(80).optional(), campaignId: z.number().int().positive(), scope: z.enum(["read","write"]).default("read") });
const deleteSchema = z.object({ id: z.number().int().positive() });

export async function GET() {
  const user = await requireUser();
  return NextResponse.json({ tokens: listApiTokens(user.id) });
}

export async function POST(req: Request) {
  const user = await requireUser();
  const input = createSchema.safeParse(await req.json());
  if (!input.success) return NextResponse.json({error:"Campaign required"}, {status:400});
  const { name, campaignId, scope } = input.data;
  let created;
  try { created = createApiToken(user.id, name || "MCP token", campaignId, scope); }
  catch { return NextResponse.json({error:"Forbidden"},{status:403}); }

  return NextResponse.json({ token: created, tokens: listApiTokens(user.id) });
}

export async function DELETE(req: Request) {
  const user = await requireUser();
  const { id } = deleteSchema.parse(await req.json());
  revokeApiToken(user.id, id);
  return NextResponse.json({ tokens: listApiTokens(user.id) });
}
