import { eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { users, type User } from "@/db/schema";
import { encrypt } from "./crypto";
import type { InstagramAccount } from "./instagram";

const isAllowed = (instagramId: string, allowed: string[]) => allowed.includes(instagramId);

/** One sign-in can share several accounts. Only the one that may use the app is taken. */
export function chooseAccount(
  shared: InstagramAccount[],
  allowed: string[],
): { account: InstagramAccount } | { problem: "none" | "private" | "several"; id?: string } {
  const usable = shared.filter(({ id }) => isAllowed(id, allowed));
  if (!shared[0]) return { problem: "none" };
  if (usable.length > 1 || (!usable[0] && shared.length > 1)) return { problem: "several" };
  return usable[0] ? { account: usable[0] } : { problem: "private", id: shared[0].id };
}

/** Creates or updates the account. Returns null, saving nothing, for anyone not allowed. */
export async function signInAccount(
  db: Db,
  account: InstagramAccount,
  options: { allowed: string[]; encryptionKey: string },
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
  allowed: string[],
): Promise<User | null> {
  const user = await db.query.users.findFirst({ where: eq(users.id, userId) });
  return user && isAllowed(user.instagramId, allowed) ? user : null;
}
