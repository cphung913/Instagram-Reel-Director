import "server-only";
import { getIronSession } from "iron-session";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/db/client";
import type { User } from "@/db/schema";
import { env } from "@/env";
import { allowedAccounts, findAllowedUser } from "./accounts";

type SessionData = { userId?: string; oauthState?: string; oauthPopup?: boolean };

export async function session() {
  return getIronSession<SessionData>(await cookies(), {
    password: env().SESSION_SECRET,
    cookieName: "reel_session",
    ttl: 60 * 60 * 24 * 30,
    cookieOptions: {
      secure: env().APP_URL.startsWith("https://"),
      sameSite: "lax",
      httpOnly: true,
    },
  });
}

export async function currentUser(): Promise<User | null> {
  const { userId } = await session();
  return userId ? findAllowedUser(db(), userId, allowedAccounts(env())) : null;
}

export async function requireUser(): Promise<User> {
  return (await currentUser()) ?? redirect("/");
}
