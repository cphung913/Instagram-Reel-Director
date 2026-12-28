import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { instagram } from "@/server/instagram";
import { session } from "@/server/session";

export async function GET() {
  const current = await session();
  current.oauthState = randomBytes(24).toString("base64url");
  await current.save();
  return NextResponse.redirect(instagram().authorizeUrl(current.oauthState));
}
