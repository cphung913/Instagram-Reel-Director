import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { db } from "@/db/client";
import { env } from "@/env";
import { chooseAccount, signInAccount } from "@/server/accounts";
import { instagram } from "@/server/instagram";
import { endedAtMeta, InstagramError } from "@/server/instagram/errors";
import { logError } from "@/server/log";
import { session } from "@/server/session";

// Built from APP_URL, because behind a proxy request.url holds an internal address.
const goTo = (path: string, params: Record<string, string>) =>
  NextResponse.redirect(`${env().APP_URL}${path}?${new URLSearchParams(params)}`);

export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams;
  const current = await session();
  const expected = current.oauthState;
  // In the pop-up, a page that hands the answer to the window behind it and closes.
  const path = current.oauthPopup ? "/signed-in" : "/";
  const home = (params: Record<string, string> = {}) => goTo(path, params);
  current.oauthState = undefined;
  current.oauthPopup = undefined;
  await current.save();

  const ended = endedAtMeta(query);
  if (ended) {
    if (ended.problem === "refused") logError("Meta stopped a sign-in", ended.log);
    return home({ problem: ended.problem });
  }
  const code = query.get("code");
  if (!code || !expected || query.get("state") !== expected) return home({ problem: "expired" });

  try {
    const allowed = env().ALLOWED_INSTAGRAM_IDS;
    const choice = chooseAccount(await instagram().signIn(code), allowed);
    if ("problem" in choice)
      // The ID is shown to its own owner, who needs it to ask for access.
      return home({ problem: choice.problem, ...(choice.id && { account: choice.id }) });
    const userId = await signInAccount(db(), choice.account, {
      allowed,
      encryptionKey: env().TOKEN_ENCRYPTION_KEY,
    });
    if (!userId) return home({ problem: "private", account: choice.account.id });
    current.userId = userId;
    await current.save();
    return home();
  } catch (error) {
    logError("Instagram sign-in failed", error);
    const reason = error instanceof InstagramError ? error.reason : "unknown";
    return home({ problem: reason === "unknown" ? "failed" : reason });
  }
}
