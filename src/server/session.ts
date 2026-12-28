import "server-only";
import { getIronSession } from "iron-session";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { users, type User } from "@/db/schema";
import { env } from "@/env";
import { isAllowed, type Allowed } from "./accounts";

type SessionData = { userId?: string; oauthState?: string };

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

export const allowedAccounts = (): Allowed =>
  env().FAKE_SERVICES ? "anyone" : env().ALLOWED_INSTAGRAM_IDS;

export async function currentUser(): Promise<User | null> {
  const { userId } = await session();
  if (!userId) return null;
  const user = await db().query.users.findFirst({ where: eq(users.id, userId) });
  if (!user) return null;
  // Checked on every request, so removing someone from the list locks them out.
  return isAllowed(user.instagramId, allowedAccounts()) ? user : null;
}

export async function requireUser(): Promise<User> {
  return (await currentUser()) ?? redirect("/");
}
