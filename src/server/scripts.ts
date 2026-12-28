import { and, asc, count, desc, eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { clips, ideas, parts, reels, scriptEdits, type Part, type Reel } from "@/db/schema";
import { UserError } from "./errors";
import { creatorContext } from "./ideas";
import { folders } from "./storage/keys";
import type { Storage } from "./storage/types";
import type { PartText, Writer } from "./writer/types";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export const MAX_PART_SECONDS = 90;
const MAX_PARTS = 12;

export type ReelStep = "script" | "film";

export async function listReels(db: Db, userId: string): Promise<(Reel & { step: ReelStep })[]> {
  const rows = await db
    .select({ reel: reels, takes: count(clips.id) })
    .from(reels)
    .leftJoin(parts, eq(parts.reelId, reels.id))
    .leftJoin(clips, eq(clips.partId, parts.id))
    .where(eq(reels.userId, userId))
    .groupBy(reels.id)
    .orderBy(desc(reels.updatedAt));
  return rows.map(({ reel, takes }) => ({ ...reel, step: takes ? "film" : "script" }));
}

export async function getReel(
  db: Db | Tx,
  userId: string,
  reelId: string,
): Promise<{ reel: Reel; parts: Part[] } | null> {
  const reel = await db.query.reels.findFirst({
    where: and(eq(reels.id, reelId), eq(reels.userId, userId)),
  });
  if (!reel) return null;
  return {
    reel,
    parts: await db.query.parts.findMany({
      where: eq(parts.reelId, reel.id),
      orderBy: asc(parts.position),
    }),
  };
}

export async function createReel(
  db: Db,
  userId: string,
  ideaId: string,
  writer: Writer,
): Promise<string> {
  const idea = await db.query.ideas.findFirst({
    where: and(eq(ideas.id, ideaId), eq(ideas.userId, userId), eq(ideas.status, "accepted")),
  });
  if (!idea) throw new UserError("That idea is no longer in your saved ideas.");
  const script = await writer.writeScript(await creatorContext(db, userId), idea);
  if (!script.parts.length) throw new UserError("No script came back. Please try again.");

  return db.transaction(async (tx) => {
    const [reel] = await tx
      .insert(reels)
      .values({ userId, ideaId, title: script.title || idea.hook })
      .returning({ id: reels.id });
    await tx
      .insert(parts)
      .values(
        script.parts
          .slice(0, MAX_PARTS)
          .map((part, position) => ({ ...withinLimits(part), position, reelId: reel!.id })),
      );
    return reel!.id;
  });
}

/** Changes one part with its reel locked, so two changes can't mix up the order. */
export async function changePart<T>(
  db: Db,
  userId: string,
  partId: string,
  change: (tx: Tx, part: Part, siblings: Part[]) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    const [owned] = await tx
      .select({ reelId: reels.id })
      .from(parts)
      .innerJoin(reels, eq(parts.reelId, reels.id))
      .where(and(eq(parts.id, partId), eq(reels.userId, userId)))
      .for("update", { of: reels });
    const siblings = owned ? (await getReel(tx, userId, owned.reelId))!.parts : [];
    const part = siblings.find((sibling) => sibling.id === partId);
    if (!part) throw new UserError("That part no longer exists.");
    const result = await change(tx, part, siblings);
    await tx.update(reels).set({ updatedAt: new Date() }).where(eq(reels.id, part.reelId));
    return result;
  });
}

async function replaceText(
  db: Db,
  userId: string,
  partId: string,
  text: PartText,
  edit: { source: "user" } | { source: "rewrite"; request: string },
) {
  await changePart(db, userId, partId, async (tx, part) => {
    const [before, after] = [partText(part), partText(text)];
    if (sameText(before, after)) return;
    await tx.update(parts).set(after).where(eq(parts.id, partId));
    await tx.insert(scriptEdits).values({ userId, before, after, ...edit });
  });
}

export async function savePart(db: Db, userId: string, partId: string, text: PartText) {
  if (!text.words && !text.shot)
    throw new UserError("Write what to say, or what to film if nobody speaks.");
  if (text.targetSeconds < 1 || text.targetSeconds > MAX_PART_SECONDS)
    throw new UserError(`A part can be 1 to ${MAX_PART_SECONDS} seconds long.`);
  await replaceText(db, userId, partId, text, { source: "user" });
}

export async function rewritePart(
  db: Db,
  userId: string,
  partId: string,
  request: string,
  writer: Writer,
) {
  const [row] = await db.select({ reelId: parts.reelId }).from(parts).where(eq(parts.id, partId));
  const script = row && (await getReel(db, userId, row.reelId));
  if (!script) throw new UserError("That part no longer exists.");
  const rewritten = await writer.rewritePart(
    await creatorContext(db, userId),
    { title: script.reel.title, parts: script.parts.map(partText) },
    script.parts.findIndex((part) => part.id === partId),
    request,
  );
  await replaceText(db, userId, partId, withinLimits(rewritten), { source: "rewrite", request });
}

export async function movePart(db: Db, userId: string, partId: string, by: -1 | 1) {
  await changePart(db, userId, partId, async (tx, part, siblings) => {
    const neighbour = siblings[siblings.indexOf(part) + by];
    if (!neighbour) return;
    await tx.update(parts).set({ position: neighbour.position }).where(eq(parts.id, part.id));
    await tx.update(parts).set({ position: part.position }).where(eq(parts.id, neighbour.id));
  });
}

export async function deletePart(
  db: Db,
  storage: Storage,
  userId: string,
  partId: string,
  knownTakes: number,
) {
  await changePart(db, userId, partId, async (tx, part, siblings) => {
    if (siblings.length === 1)
      throw new UserError("A reel needs at least one part. You can delete the whole reel instead.");
    // The user agreed to lose the takes they could see, not one that arrived since.
    if ((await tx.$count(clips, eq(clips.partId, partId))) > knownTakes)
      throw new UserError("This part has a new take. Look at it before deleting the part.");
    await tx.delete(parts).where(eq(parts.id, partId));
    // Last, so that a failure here undoes the rest and the user can try again.
    await storage.deletePrefix(folders.part(userId, part.reelId, partId));
  });
}

export async function deleteReel(db: Db, storage: Storage, userId: string, reelId: string) {
  await db.transaction(async (tx) => {
    const deleted = await tx
      .delete(reels)
      .where(and(eq(reels.id, reelId), eq(reels.userId, userId)))
      .returning({ id: reels.id });
    if (deleted.length) await storage.deletePrefix(folders.reel(userId, reelId));
  });
}

const partText = ({ words, shot, framing, targetSeconds }: PartText): PartText => ({
  words,
  shot,
  framing,
  targetSeconds,
});

const sameText = (a: PartText, b: PartText) =>
  a.words === b.words &&
  a.shot === b.shot &&
  a.framing === b.framing &&
  a.targetSeconds === b.targetSeconds;

/** What the app writes itself is brought within the limits instead of refused. */
const withinLimits = (part: PartText): PartText => ({
  words: part.words.trim(),
  shot: part.shot.trim(),
  framing: part.framing.trim(),
  targetSeconds: Math.min(Math.max(Math.round(part.targetSeconds), 1), MAX_PART_SECONDS),
});
