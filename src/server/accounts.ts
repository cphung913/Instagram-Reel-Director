import { eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { users, type User } from "@/db/schema";
import { encrypt } from "./crypto";
import type { InstagramAccount } from "./instagram";

/** Who may use this copy of the app. "anyone" is only for the fake sign-in. */
export type Allowed = "anyone" | string[];

export const isAllowed = (instagramId: string, allowed: Allowed) =>
  allowed === "anyone" || allowed.includes(instagramId);

/** Creates or updates the account. Returns null, saving nothing, for anyone not allowed. */
export async function signInAccount(
  db: Db,
  account: InstagramAccount,
  options: { allowed: Allowed; encryptionKey: string },
): Promise<string | null> {
  if (!isAllowed(account.id, options.allowed)) return null;
  const details = {
    username: account.username,
    accessTokenEncrypted: encrypt(account.accessToken, options.encryptionKey),
    accessTokenExpiresAt: account.expiresAt,
  };
  const [user] = await db
    .insert(users)
    .values({ instagramId: account.id, ...details })
    .onConflictDoUpdate({ target: users.instagramId, set: details })
    .returning({ id: users.id });
  return user!.id;
}

/** Checked on every request, so taking someone off the list locks them out at once. */
export async function findAllowedUser(
  db: Db,
  userId: string,
  allowed: Allowed,
): Promise<User | null> {
  const user = await db.query.users.findFirst({ where: eq(users.id, userId) });
  return user && isAllowed(user.instagramId, allowed) ? user : null;
}
