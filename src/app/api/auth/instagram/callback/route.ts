import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { db } from "@/db/client";
import { env } from "@/env";
import { allowedAccounts, signInAccount } from "@/server/accounts";
import { instagram } from "@/server/instagram";
import { logError } from "@/server/log";
import { session } from "@/server/session";

// Built from APP_URL, because behind a proxy request.url holds an internal address.
const home = (params: Record<string, string> = {}) =>
  NextResponse.redirect(`${env().APP_URL}/?${new URLSearchParams(params)}`);

export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams;
  const current = await session();
  const expected = current.oauthState;
  current.oauthState = undefined;
  await current.save();

  if (query.get("error")) return home({ problem: "cancelled" });
  const code = query.get("code");
  if (!code || !expected || query.get("state") !== expected) return home({ problem: "expired" });

  try {
    const account = await instagram().signIn(code);
    const userId = await signInAccount(db(), account, {
      allowed: allowedAccounts(env()),
      encryptionKey: env().TOKEN_ENCRYPTION_KEY,
    });
    // The ID is shown to its own owner, who needs it to ask for access.
    if (!userId) return home({ problem: "private", account: account.id });
    current.userId = userId;
    await current.save();
    return home();
  } catch (error) {
    logError("Instagram sign-in failed", error);
    return home({ problem: "failed" });
  }
}
