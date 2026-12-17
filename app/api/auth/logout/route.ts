import { NextResponse } from "next/server";
import { clearSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  await clearSession();
  if (req.headers.get("accept")?.includes("text/html")) {
    return new NextResponse(null, {status:303, headers:{ Location:"/login", "Clear-Site-Data":'"cache"' }});
  }
  return NextResponse.json({ ok: true });
}
