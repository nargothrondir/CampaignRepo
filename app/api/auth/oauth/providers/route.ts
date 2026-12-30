import { NextResponse } from "next/server";

export async function GET() {
  return NextResponse.json({ providers: { google: false, github: false }, openRegistration: false });
}
