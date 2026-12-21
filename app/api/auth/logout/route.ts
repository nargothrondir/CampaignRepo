import { NextResponse } from "next/server";
import { isReadOnly } from "@/lib/maintenance";
import { clearSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (isReadOnly()) {
    const response = new NextResponse(null, {status:303, headers:{ Location:"/login", "Clear-Site-Data":'"cache"' }});
    response.cookies.delete("campaignrepo_session");
    return response;
  }
  await clearSession();
  if (req.headers.get("accept")?.includes("text/html")) {
    return new NextResponse(null, {status:303, headers:{ Location:"/login", "Clear-Site-Data":'"cache"' }});
  }
  return NextResponse.json({ ok: true });
}
