import { and, desc, eq, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { pastReels, profiles, users, type Profile, type User } from "@/db/schema";
import { decrypt } from "./crypto";
import { UserError } from "./errors";
import type { Instagram } from "./instagram";
import { folders } from "./storage/keys";
import type { Storage } from "./storage/types";
import type { ProfileText, Writer } from "./writer";

const REELS_READ = 20;

/** Every account has a profile. It is made on first use. */
export async function getProfile(db: Db, userId: string): Promise<Profile> {
  await db.insert(profiles).values({ userId }).onConflictDoNothing();
  return (await db.query.profiles.findFirst({ where: eq(profiles.userId, userId) }))!;
}

export const getPastReels = (db: Db, userId: string) =>
  db.query.pastReels.findMany({
    where: eq(pastReels.userId, userId),
    orderBy: desc(pastReels.postedAt),
    limit: REELS_READ,
  });

/** Reads recent reels, then drafts a profile unless the user has already confirmed one. */
export async function importPastReels(
  db: Db,
  user: User,
  services: { instagram: Instagram; writer: Writer; encryptionKey: string },
): Promise<number> {
  let found;
  try {
    const token = decrypt(user.accessTokenEncrypted, services.encryptionKey);
    found = await services.instagram.recentReels(token, REELS_READ);
  } catch (error) {
    console.error("Reading past reels failed", error);
    throw new UserError(
      "Instagram didn't share your reels. Sign out and in again to renew access, or fill in your profile yourself.",
    );
  }
  if (!found.length) return 0;

  await db
    .insert(pastReels)
    .values(found.map(({ id, ...reel }) => ({ ...reel, userId: user.id, instagramMediaId: id })))
    .onConflictDoUpdate({
      target: [pastReels.userId, pastReels.instagramMediaId],
      set: { caption: sql`excluded.caption`, results: sql`excluded.results` },
    });

  if (!(await getProfile(db, user.id)).confirmed) {
    const draft = await services.writer.draftProfile(await getPastReels(db, user.id));
    // Checked again here, in case the user confirmed their own words meanwhile.
    await db
      .update(profiles)
      .set(draft)
      .where(and(eq(profiles.userId, user.id), eq(profiles.confirmed, false)));
  }
  return found.length;
}

export async function saveProfile(
  db: Db,
  userId: string,
  input: ProfileText & { tasteSummary: string },
) {
  if (!input.topics || !input.audience || !input.style)
    throw new UserError("Please fill in topics, audience and style.");
  const current = await getProfile(db, userId);
  // Clearing the summary hands it back to the app to write.
  const tasteEdited =
    input.tasteSummary !== "" &&
    (current.tasteEdited || input.tasteSummary !== current.tasteSummary);
  await db
    .update(profiles)
    .set({ ...input, tasteEdited, confirmed: true })
    .where(eq(profiles.userId, userId));
}

export async function deleteAccount(db: Db, storage: Storage, userId: string) {
  await db.transaction(async (tx) => {
    await tx.delete(users).where(eq(users.id, userId));
    await storage.deletePrefix(folders.user(userId));
  });
}
