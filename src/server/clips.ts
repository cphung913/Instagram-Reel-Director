import { createReadStream, createWriteStream } from "node:fs";
import path from "node:path";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { and, asc, desc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { MAX_CLIP_BYTES, MAX_CLIP_MB, pieceSizes } from "@/clip-size";
import type { Db } from "@/db/client";
import { clips, parts, reels, type Clip } from "@/db/schema";
import { checkClip } from "@/media/checks";
import { convert } from "@/media/convert";
import { measure } from "@/media/measure";
import { isStopping } from "@/media/run";
import type { Critic } from "./critic/types";
import { UserError, userMessage } from "./errors";
import { isStuck, STUCK_MINUTES, type Queue } from "./queue";
import { changePart, type Tx } from "./scripts";
import { folders } from "./storage/keys";
import type { Storage } from "./storage/types";
import { inWorkFolder } from "./work-folder";

const pieceKey = (clip: Pick<Clip, "folder">, piece: number) =>
  `${clip.folder}/original/${String(piece).padStart(3, "0")}`;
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

async function partToFilm(db: Db, userId: string, partId: string, options = { wait: false }) {
  const query = db
    .select({ id: parts.id, reelId: parts.reelId, words: parts.words, shot: parts.shot })
    .from(parts)
    .innerJoin(reels, eq(parts.reelId, reels.id))
    .where(and(eq(parts.id, partId), eq(reels.userId, userId)));
  const [part] = await (options.wait ? query.for("key share", { of: parts }) : query);
  if (!part) throw new UserError("That part no longer exists.");
  return part;
}

type Upload = { partId: string; clipId: string };
const uploadFolder = (userId: string, part: { id: string; reelId: string }, clipId: string) =>
  `${folders.part(userId, part.reelId, part.id)}/${clipId.toLowerCase()}`;

/** Stores one piece of an upload. Nothing shows on the page until `finishUpload`. */
export async function addPiece(
  db: Db,
  storage: Storage,
  userId: string,
  { partId, clipId }: Upload,
  piece: number,
  body: Readable,
) {
  if (!Number.isInteger(piece) || piece < 0 || piece >= pieceSizes(MAX_CLIP_BYTES).length)
    throw new UserError("That piece of the clip isn't expected.");
  const folder = uploadFolder(userId, await partToFilm(db, userId, partId), clipId);
  if (await getClip(db, userId, clipId)) throw new UserError("That take is already uploaded.");
  await storage.put(pieceKey({ folder }, piece), body, "application/octet-stream");
  // Waits for a deletion under way, which may have emptied the folder just before this piece came.
  await orForget(storage, folder, partToFilm(db, userId, partId, { wait: true }));
}

/** Turns uploaded pieces into a new take and queues it. Safe to repeat if the answer got lost. */
export async function finishUpload(
  db: Db,
  { storage, queue }: { storage: Storage; queue: Queue },
  userId: string,
  { partId, clipId, bytes }: Upload & { bytes: number },
) {
  if (await getClip(db, userId, clipId)) return;
  if (bytes > MAX_CLIP_BYTES)
    throw new UserError(`That file is over ${MAX_CLIP_MB} MB. Film a shorter take or in 1080p.`);
  const { words, shot, ...part } = await partToFilm(db, userId, partId);
  const folder = uploadFolder(userId, part, clipId);
  const expected = pieceSizes(bytes);
  const stored = await Promise.all(expected.map((_, i) => storage.size(pieceKey({ folder }, i))));
  if (!expected.length || expected.some((size, i) => size !== stored[i]))
    throw new UserError("Part of the clip didn't arrive. Please choose it again.");

  const added = await orForget(
    storage,
    folder,
    changePart(db, userId, partId, (tx) =>
      tx
        .insert(clips)
        .values({ id: clipId, partId, folder, pieces: expected.length, words, shot })
        .onConflictDoNothing()
        .returning(),
    ),
  );
  if (added[0]) await enqueue(db, queue, added[0]);
}

/** When the part was deleted during an upload, its files must go too. */
async function orForget<T>(storage: Storage, folder: string, change: Promise<T>): Promise<T> {
  try {
    return await change;
  } catch (error) {
    if (error instanceof UserError) await storage.deletePrefix(folder);
    throw error;
  }
}

async function enqueue(db: Db, queue: Queue, { id, folder }: Pick<Clip, "id" | "folder">) {
  try {
    await queue.send({ type: "clip", clipId: id, folder });
  } catch (error) {
    await fail(db, id, userMessage(error));
  }
}

/** Leaves a take alone that is ready, in case an older attempt fails after a newer one worked. */
const fail = (db: Db, clipId: string, error: string) =>
  db
    .update(clips)
    .set({ status: "failed", error })
    .where(and(eq(clips.id, clipId), eq(clips.status, "processing")));

export const canRetry = (clip: Clip) => clip.status === "failed" || isStuck(clip);

const critiqueStuck = ({ critiqueStatus, updatedAt }: Clip) =>
  isStuck({ status: critiqueStatus ?? "", updatedAt });
export const beingWatched = (clip: Clip) =>
  clip.status === "ready" && clip.critiqueStatus === "processing" && !critiqueStuck(clip);
export const canAskForCritique = (clip: Clip) =>
  clip.status === "ready" && clip.critiqueStatus !== "ready" && !beingWatched(clip);

export async function retryClip(db: Db, queue: Queue, userId: string, clipId: string) {
  const clip = await getClip(db, userId, clipId);
  if (!clip) throw new UserError("That take no longer exists.");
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
  if (restarted.length) await enqueue(db, queue, clip);
}

const failCritique = (db: Db, clipId: string, critiqueError: string) =>
  db
    .update(clips)
    .set({ critiqueStatus: "failed", critiqueError })
    .where(and(eq(clips.id, clipId), eq(clips.critiqueStatus, "processing")));

/** Has the AI watch a take it hasn't watched, or couldn't. */
export async function askForCritique(db: Db, queue: Queue, userId: string, clipId: string) {
  const clip = await getClip(db, userId, clipId);
  if (!clip) throw new UserError("That take no longer exists.");
  const started = await db
    .update(clips)
    .set({ critiqueStatus: "processing", critiqueError: null })
    .where(
      and(
        eq(clips.id, clipId),
        eq(clips.status, "ready"),
        or(
          isNull(clips.critiqueStatus),
          eq(clips.critiqueStatus, "failed"),
          and(
            eq(clips.critiqueStatus, "processing"),
            lt(clips.updatedAt, sql`now() - make_interval(mins => ${STUCK_MINUTES})`),
          ),
        ),
      ),
    )
    .returning({ id: clips.id });
  if (started.length) await enqueueCritique(db, queue, clipId);
}

async function enqueueCritique(db: Db, queue: Queue, clipId: string) {
  try {
    await queue.send({ type: "critique", clipId });
  } catch (error) {
    await failCritique(db, clipId, userMessage(error));
  }
}

async function* readOriginal(storage: Storage, clip: Clip) {
  for (let piece = 0; piece < clip.pieces; piece++)
    yield* await storage.read(pieceKey(clip, piece));
}

/**
 * Runs in the worker. A take can be used as soon as it is prepared, before the critique is in.
 * A job for a take that is ready asks for its critique, in case an earlier attempt didn't get there.
 */
export async function processClip(
  db: Db,
  { storage, queue }: { storage: Storage; queue: Queue },
  job: { clipId: string; folder: string },
) {
  await prepareClip(db, storage, job);
  const row = await owned(db, eq(clips.id, job.clipId));
  if (row && needsCritique(row.clip)) await enqueueCritique(db, queue, job.clipId);
}

const needsCritique = (clip: Clip) =>
  clip.status === "ready" && clip.critiqueStatus === "processing";

/** Checks the take and makes the copy that is played and edited. */
async function prepareClip(
  db: Db,
  storage: Storage,
  { clipId, folder }: { clipId: string; folder: string },
) {
  const row = await owned(db, eq(clips.id, clipId));
  // Deleted, perhaps while an earlier attempt was still storing files.
  if (!row) return storage.deletePrefix(folder);
  if (row.clip.status !== "processing") return;
  const { clip, part, userId } = row;

  try {
    await inWorkFolder(async (work) => {
      const original = path.join(work, "original");
      const video = path.join(work, "video.mp4");
      await pipeline(readOriginal(storage, clip), createWriteStream(original));
      const measured = await measure(original);
      await convert(original, video, measured);
      await storage.put(videoKey(clip), createReadStream(video), "video/mp4");
      const checked = checkClip(measured, { words: clip.words, targetSeconds: part.targetSeconds });

      await changePart(db, userId, part.id, async (tx, current) => {
        await tx
          .update(clips)
          .set({
            status: "ready",
            critiqueStatus: "processing",
            seconds: measured.seconds,
            ...checked,
          })
          // Another worker may have prepared it meanwhile, and its critique must stay.
          .where(and(eq(clips.id, clipId), eq(clips.status, "processing")));
        if (!current.chosenByUser) await useBestTake(tx, part.id);
      });
    });
  } catch (error) {
    // The next worker does it again.
    if (isStopping()) throw error;
    await fail(db, clipId, userMessage(error));
  }
  // Deleted while it was being processed, so nothing of it may stay.
  if (!(await owned(db, eq(clips.id, clipId)))) await storage.deletePrefix(folder);
}

/** Puts the newest take without problems in the reel, or none. */
async function useBestTake(tx: Tx, partId: string) {
  const takes = await tx.query.clips.findMany({
    where: and(eq(clips.partId, partId), eq(clips.status, "ready")),
    orderBy: desc(clips.createdAt),
  });
  const best = takes.find((take) => take.problems.length === 0);
  await tx
    .update(parts)
    .set({ chosenClipId: best?.id ?? null, chosenByUser: false })
    .where(eq(parts.id, partId));
}

/** Runs in the worker. The verdict is advice, so it never changes which take is in the reel. */
export async function processCritique(
  db: Db,
  { storage, critic }: { storage: Storage; critic: Critic },
  { clipId }: { clipId: string },
) {
  const row = await owned(db, eq(clips.id, clipId));
  if (!row || !needsCritique(row.clip)) return;
  const { clip, part } = row;
  try {
    // Positions have gaps once a part is deleted, so the first part's isn't always 0.
    const first = await db.query.parts.findFirst({
      where: eq(parts.reelId, part.reelId),
      orderBy: asc(parts.position),
    });
    await inWorkFolder(async (work) => {
      const file = path.join(work, "video.mp4");
      await pipeline(await storage.read(videoKey(clip)), createWriteStream(file));
      const critique = await critic.watch({
        file,
        seconds: clip.seconds!,
        words: clip.words,
        shot: clip.shot,
        framing: part.framing,
        targetSeconds: part.targetSeconds,
        opensReel: part.id === first?.id,
      });
      await db
        .update(clips)
        .set({ critiqueStatus: "ready", critique })
        .where(and(eq(clips.id, clipId), eq(clips.critiqueStatus, "processing")));
    });
  } catch (error) {
    if (isStopping()) throw error;
    await failCritique(db, clipId, userMessage(error));
  }
}

/** The user can use any take that plays, whatever the checks said. */
export async function chooseClip(db: Db, userId: string, clipId: string) {
  const gone = "That take no longer exists.";
  const clip = await getClip(db, userId, clipId);
  if (!clip) throw new UserError(gone);
  await changePart(db, userId, clip.partId, async (tx, part) => {
    // Looked up again with the reel locked, because it may have been deleted meanwhile.
    const take = await tx.query.clips.findFirst({
      where: and(eq(clips.id, clip.id), eq(clips.partId, part.id)),
    });
    if (!take) throw new UserError(gone);
    if (take.status !== "ready") throw new UserError("That take isn't ready to use.");
    await tx
      .update(parts)
      .set({ chosenClipId: clip.id, chosenByUser: true })
      .where(eq(parts.id, part.id));
  });
}

/** Deletes one take with its files. Doing it again changes nothing. */
export async function deleteClip(db: Db, storage: Storage, userId: string, clipId: string) {
  const clip = await getClip(db, userId, clipId);
  if (!clip) return;
  await changePart(db, userId, clip.partId, async (tx, part) => {
    await tx.delete(clips).where(and(eq(clips.id, clip.id), eq(clips.partId, part.id)));
    if (part.chosenClipId === clip.id) await useBestTake(tx, part.id);
    // Last, so that a failure here undoes the rest and the user can try again.
    await storage.deletePrefix(clip.folder);
  });
}

export const scriptChanged = (
  clip: Pick<Clip, "words" | "shot">,
  part: { words: string; shot: string },
) => clip.words !== part.words || clip.shot !== part.shot;
