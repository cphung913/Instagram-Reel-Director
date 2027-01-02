import { createReadStream, createWriteStream } from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, lt } from "drizzle-orm";
import type { Db } from "@/db/client";
import { clips, reelExports, reels, type Clip, type ReelExport } from "@/db/schema";
import { build } from "@/media/build";
import type { Hear } from "@/media/hear";
import { isStopping } from "@/media/run";
import { videoKey } from "./clips";
import { UserError, userMessage } from "./errors";
import { isStuck, type Queue } from "./queue";
import { getReel, isMadeOf } from "./scripts";
import { folders } from "./storage/keys";
import type { Storage } from "./storage/types";
import { inWorkFolder } from "./work-folder";

/** Keeps the work within the time a job may take. Reels are far shorter. */
const MAX_MINUTES = 5;

export const listExports = (db: Db, reelId: string) =>
  db.query.reelExports.findMany({
    where: eq(reelExports.reelId, reelId),
    orderBy: desc(reelExports.createdAt),
  });

/** Starts building the reel from the takes in use, unless that is already done or under way. */
export async function startExport(
  db: Db,
  queue: Queue,
  userId: string,
  reelId: string,
  { captions }: { captions: boolean },
) {
  const added = await db.transaction(async (tx) => {
    // Locked, so a double tap can't start two.
    await tx
      .select({ id: reels.id })
      .from(reels)
      .where(and(eq(reels.id, reelId), eq(reels.userId, userId)))
      .for("update");
    const found = await getReel(tx, userId, reelId);
    if (!found) throw new UserError("That reel no longer exists.");
    const clipIds = found.parts.map((part) => part.chosenClipId).filter((id) => id !== null);
    if (clipIds.length < found.parts.length)
      throw new UserError("Every part needs a take first. Go back to filming.");
    const takes = await tx.query.clips.findMany({ where: inArray(clips.id, clipIds) });
    const seconds = takes.reduce((sum, take) => sum + (take.seconds ?? 0), 0);
    if (seconds > MAX_MINUTES * 60)
      throw new UserError(`The takes add up to over ${MAX_MINUTES} minutes. Use shorter ones.`);

    const [latest] = await tx.query.reelExports.findMany({
      where: eq(reelExports.reelId, found.reel.id),
      orderBy: desc(reelExports.createdAt),
      limit: 1,
    });
    if (
      latest &&
      isMadeOf(latest, found.parts) &&
      latest.captions === captions &&
      latest.status !== "failed" &&
      !isStuck(latest)
    )
      return null;
    const id = randomUUID();
    const folder = folders.export(userId, found.reel.id, id);
    await tx.insert(reelExports).values({ id, reelId: found.reel.id, clipIds, folder, captions });
    await tx.update(reels).set({ updatedAt: new Date() }).where(eq(reels.id, found.reel.id));
    return { id, folder };
  });
  if (!added) return;
  try {
    await queue.send({ type: "export", exportId: added.id, folder: added.folder });
  } catch (error) {
    await fail(db, added.id, userMessage(error));
  }
}

const fail = (db: Db, exportId: string, error: string) =>
  db
    .update(reelExports)
    .set({ status: "failed", error })
    .where(and(eq(reelExports.id, exportId), eq(reelExports.status, "processing")));

export const exportKey = (made: Pick<ReelExport, "folder">) => `${made.folder}/reel.mp4`;

export async function getExport(db: Db, userId: string, exportId: string) {
  const [row] = await db
    .select({ made: reelExports, title: reels.title })
    .from(reelExports)
    .innerJoin(reels, eq(reelExports.reelId, reels.id))
    .where(and(eq(reelExports.id, exportId), eq(reels.userId, userId)));
  return row ?? null;
}

/** Runs in the worker. */
export async function processExport(
  db: Db,
  { storage, hear }: { storage: Storage; hear: Hear },
  { exportId, folder }: { exportId: string; folder: string },
) {
  const made = await db.query.reelExports.findFirst({ where: eq(reelExports.id, exportId) });
  // Deleted, perhaps while an earlier attempt was still storing the video.
  if (!made) return storage.deletePrefix(folder);
  if (made.status !== "processing") return;

  try {
    await inWorkFolder(async (work) => {
      const output = path.join(work, "reel.mp4");
      const takes = await fetchTakes(db, storage, made.clipIds, work);
      await build(takes, work, output, made.captions ? hear : undefined);
      await storage.put(exportKey(made), createReadStream(output), "video/mp4");
      const finished = await db
        .update(reelExports)
        .set({ status: "ready" })
        .where(and(eq(reelExports.id, exportId), eq(reelExports.status, "processing")))
        .returning({ id: reelExports.id });
      if (finished.length) await forgetOlder(db, storage, made);
    });
  } catch (error) {
    // The next worker does it again.
    if (isStopping()) throw error;
    await fail(db, exportId, userMessage(error));
  }
  // Locked by a deletion under way, this waits for it. Nothing of a deleted reel may stay.
  const [kept] = await db
    .select({ id: reelExports.id })
    .from(reelExports)
    .where(eq(reelExports.id, exportId))
    .for("key share");
  if (!kept) await storage.deletePrefix(folder);
}

async function fetchTakes(db: Db, storage: Storage, clipIds: string[], work: string) {
  const found = await db.query.clips.findMany({ where: inArray(clips.id, clipIds) });
  const takes = clipIds.map((id) => found.find((clip) => clip.id === id));
  if (!takes.every((take): take is Clip => take?.status === "ready"))
    throw new UserError("A take in this reel was deleted. Choose another one and build it again.");
  return Promise.all(
    takes.map(async (take, i) => {
      const file = path.join(work, `take-${i}.mp4`);
      await pipeline(await storage.read(videoKey(take)), createWriteStream(file));
      return { file, seconds: take.seconds!, words: take.words };
    }),
  );
}

/** Only the newest finished video of a reel is kept. */
async function forgetOlder(db: Db, storage: Storage, made: ReelExport) {
  const older = await db.query.reelExports.findMany({
    where: and(eq(reelExports.reelId, made.reelId), lt(reelExports.createdAt, made.createdAt)),
  });
  for (const { id, folder } of older)
    // Together, so a row stays for the next build to clean up when its files couldn't be deleted.
    await db.transaction(async (tx) => {
      await tx.delete(reelExports).where(eq(reelExports.id, id));
      await storage.deletePrefix(folder);
    });
}

/** A name for the downloaded file that every phone and computer accepts. */
export const fileName = (title: string) => {
  const plain = title
    .normalize("NFKD")
    .replaceAll(/\p{M}/gu, "")
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, " ");
  return `${plain.trim().slice(0, 60).trim().replaceAll(" ", "-") || "reel"}.mp4`;
};
