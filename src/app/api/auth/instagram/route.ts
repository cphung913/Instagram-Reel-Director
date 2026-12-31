import { randomBytes } from "node:crypto";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { env, missingSignInSettings } from "@/env";
import { instagram } from "@/server/instagram";
import { session } from "@/server/session";

export async function GET(request: NextRequest) {
  // The front page says what is missing.
  if (missingSignInSettings(env()).length) return NextResponse.redirect(env().APP_URL);
  const popup = request.nextUrl.searchParams.has("popup");
  const current = await session();
  current.oauthState = randomBytes(24).toString("base64url");
  current.oauthPopup = popup;
  await current.save();
  return NextResponse.redirect(instagram().authorizeUrl(current.oauthState, { popup }));
}
