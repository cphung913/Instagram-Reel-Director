import { randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { and, desc, eq, inArray, lt, or, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { clips, parts, reels, type Clip } from "@/db/schema";
import { checkClip } from "@/media/checks";
import { convert } from "@/media/convert";
import { measure } from "@/media/measure";
import { UserError, userMessage } from "./errors";
import { JOB_MINUTES, type Queue } from "./queue";
import { changePart } from "./scripts";
import { folders } from "./storage/keys";
import type { Storage } from "./storage/types";

const MAX_MINUTES = 5;

export const originalKey = (clip: Pick<Clip, "folder">) => `${clip.folder}/original`;
export const videoKey = (clip: Pick<Clip, "folder">) => `${clip.folder}/video.mp4`;

export const listClips = (db: Db, partIds: string[]) =>
  db.query.clips.findMany({
    where: inArray(clips.partId, partIds),
    orderBy: desc(clips.createdAt),
  });

async function owned(db: Db, where: ReturnType<typeof eq>) {
  const [row] = await db
    .select({ clip: clips, part: parts, userId: reels.userId })
    .from(clips)
    .innerJoin(parts, eq(clips.partId, parts.id))
    .innerJoin(reels, eq(parts.reelId, reels.id))
    .where(where);
  return row;
}

export async function getClip(db: Db, userId: string, clipId: string): Promise<Clip | null> {
  const row = await owned(db, and(eq(clips.id, clipId), eq(reels.userId, userId))!);
  return row?.clip ?? null;
}

/** Stores an upload as a new take of a part and queues it for processing. */
export async function addClip(
  db: Db,
  { storage, queue }: { storage: Storage; queue: Queue },
  userId: string,
  partId: string,
  upload: Readable,
): Promise<string> {
  const [part] = await db
    .select({ reelId: parts.reelId, words: parts.words, shot: parts.shot })
    .from(parts)
    .innerJoin(reels, eq(parts.reelId, reels.id))
    .where(and(eq(parts.id, partId), eq(reels.userId, userId)));
  if (!part) throw new UserError("That part no longer exists.");

  const id = randomUUID();
  const folder = `${folders.part(userId, part.reelId, partId)}/${id}`;
  await storage.put(originalKey({ folder }), upload, "application/octet-stream");
  try {
    await changePart(db, userId, partId, async (tx) => {
      const { words, shot } = part;
      await tx.insert(clips).values({ id, partId, folder, words, shot });
    });
  } catch (error) {
    // The part was deleted during the upload.
    await storage.deletePrefix(folder);
    throw error;
  }
  await enqueue(db, queue, id);
  return id;
}

async function enqueue(db: Db, queue: Queue, clipId: string) {
  try {
    await queue.send({ type: "clip", clipId });
  } catch (error) {
    await fail(db, clipId, userMessage(error));
  }
}

const fail = (db: Db, clipId: string, error: string) =>
  db.update(clips).set({ status: "failed", error }).where(eq(clips.id, clipId));

/** A worker that dies again and again never reports back, so a take can be stuck. */
const STUCK_MINUTES = JOB_MINUTES * 4;
export const canRetry = (clip: Clip) =>
  clip.status === "failed" ||
  (clip.status === "processing" &&
    clip.updatedAt.getTime() < Date.now() - STUCK_MINUTES * 60 * 1000);

export async function retryClip(db: Db, queue: Queue, userId: string, clipId: string) {
  if (!(await getClip(db, userId, clipId))) throw new UserError("That take no longer exists.");
  const restarted = await db
    .update(clips)
    .set({ status: "processing", error: null })
    .where(
      and(
        eq(clips.id, clipId),
        or(
          eq(clips.status, "failed"),
          and(
            eq(clips.status, "processing"),
            lt(clips.updatedAt, sql`now() - make_interval(mins => ${STUCK_MINUTES})`),
          ),
        ),
      ),
    )
    .returning({ id: clips.id });
  if (restarted.length) await enqueue(db, queue, clipId);
}

/** Runs in the worker: checks the take and makes the copy that is played and edited. */
export async function processClip(db: Db, storage: Storage, clipId: string) {
  const row = await owned(db, eq(clips.id, clipId));
  if (!row || row.clip.status !== "processing") return;
  const { clip, part, userId } = row;

  const work = await mkdtemp(path.join(tmpdir(), "clip-"));
  try {
    const original = path.join(work, "original");
    const video = path.join(work, "video.mp4");
    await pipeline(await storage.read(originalKey(clip)), createWriteStream(original));
    const measured = await measure(original);
    if (measured.seconds > MAX_MINUTES * 60)
      throw new UserError(`A take can be up to ${MAX_MINUTES} minutes long.`);
    await convert(original, video, measured);
    await storage.put(videoKey(clip), createReadStream(video), "video/mp4");
    const checked = checkClip(measured, { words: clip.words, targetSeconds: part.targetSeconds });

    await changePart(db, userId, part.id, async (tx, current) => {
      await tx
        .update(clips)
        .set({ status: "ready", seconds: measured.seconds, ...checked })
        .where(eq(clips.id, clipId));
      if (current.chosenByUser) return;
      const takes = await tx.query.clips.findMany({
        where: and(eq(clips.partId, part.id), eq(clips.status, "ready")),
        orderBy: desc(clips.createdAt),
      });
      const best = takes.find((take) => take.problems.length === 0);
      await tx
        .update(parts)
        .set({ chosenClipId: best?.id ?? null })
        .where(eq(parts.id, part.id));
    });
  } catch (error) {
    const failed = await fail(db, clipId, userMessage(error));
    // Deleted while it was being processed, so nothing of it may stay.
    if (!failed.rowCount) await storage.deletePrefix(clip.folder);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

/** The user can use any take that plays, whatever the checks said. */
export async function chooseClip(db: Db, userId: string, clipId: string) {
  const clip = await getClip(db, userId, clipId);
  if (clip?.status !== "ready") throw new UserError("That take isn't ready to use.");
  await changePart(db, userId, clip.partId, (tx) =>
    tx
      .update(parts)
      .set({ chosenClipId: clipId, chosenByUser: true })
      .where(eq(parts.id, clip.partId)),
  );
}

export const scriptChanged = (
  clip: Pick<Clip, "words" | "shot">,
  part: { words: string; shot: string },
) => clip.words !== part.words || clip.shot !== part.shot;
