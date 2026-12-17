import { NextResponse } from "next/server";

// Campaign invitations grant membership only to existing accounts.
export async function POST() {
  return NextResponse.json({ error: "Ask the server operator for an account." }, { status: 403 });
}
