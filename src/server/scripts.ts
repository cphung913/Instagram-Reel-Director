import { and, asc, desc, eq, inArray, ne } from "drizzle-orm";
import type { Db } from "@/db/client";
import {
  clips,
  ideas,
  parts,
  reelExports,
  reels,
  scriptEdits,
  type Part,
  type Reel,
  type ReelExport,
} from "@/db/schema";
import { OutdatedError, UserError } from "./errors";
import { creatorContext, decideIdea, ideaStory } from "./ideas";
import { oneAtATime } from "./one-at-a-time";
import { isStuck } from "./queue";
import { folders } from "./storage/keys";
import type { Storage } from "./storage/types";
import type { PartText, Writer } from "./writer/types";

export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export const MAX_PART_SECONDS = 90;
export const MAX_PARTS = 12;
const MAX_TITLE = 200;

export type ReelStep = "script" | "film" | "finish";

/** Whether a finished video still matches the takes in use and their order. */
export const isMadeOf = (made: Pick<ReelExport, "clipIds">, parts: Pick<Part, "chosenClipId">[]) =>
  made.clipIds.length === parts.length &&
  parts.every((part, i) => part.chosenClipId === made.clipIds[i]);

export type ListedReel = Reel & {
  /** The step to open it at. */
  step: ReelStep;
  /** Whether there is a video of the takes in use. */
  finished: boolean;
  /** How many parts have a take to use. */
  filmed: number;
  partCount: number;
  /** How the newest build is doing, or null before the first. One that is stuck has failed. */
  build: ReelExport["status"] | null;
};

/** Every reel with how far it is, the last changed one first. */
export async function listReels(db: Db, userId: string): Promise<ListedReel[]> {
  const [found, allParts, exports] = await Promise.all([
    db.query.reels.findMany({ where: eq(reels.userId, userId), orderBy: desc(reels.updatedAt) }),
    db
      .select({ reelId: parts.reelId, chosenClipId: parts.chosenClipId })
      .from(parts)
      .innerJoin(reels, eq(parts.reelId, reels.id))
      .where(eq(reels.userId, userId))
      .orderBy(asc(parts.position)),
    db
      .select({
        reelId: reelExports.reelId,
        clipIds: reelExports.clipIds,
        status: reelExports.status,
        updatedAt: reelExports.updatedAt,
      })
      .from(reelExports)
      .innerJoin(reels, eq(reelExports.reelId, reels.id))
      .where(eq(reels.userId, userId))
      .orderBy(desc(reelExports.createdAt)),
  ]);
  return found.map((reel) => {
    const own = allParts.filter((part) => part.reelId === reel.id);
    const filmed = own.filter((part) => part.chosenClipId).length;
    const builds = exports.filter((made) => made.reelId === reel.id);
    const latest = builds[0];
    return {
      ...reel,
      step: filmed === own.length ? "finish" : "film",
      finished: builds.some((made) => made.status === "ready" && isMadeOf(made, own)),
      filmed,
      partCount: own.length,
      build: latest && isStuck(latest) ? "failed" : (latest?.status ?? null),
    };
  });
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

/** Writes the script of an idea. That also accepts an undecided idea, for the reason given. */
export const createReel = (
  db: Db,
  userId: string,
  ideaId: string,
  writer: Writer,
  reason: string | null = null,
) => oneAtATime(db, userId, () => writeReel(db, userId, ideaId, writer, reason));

async function writeReel(
  db: Db,
  userId: string,
  ideaId: string,
  writer: Writer,
  reason: string | null,
): Promise<string> {
  const idea = await db.query.ideas.findFirst({
    where: and(eq(ideas.id, ideaId), eq(ideas.userId, userId), ne(ideas.status, "rejected")),
  });
  if (!idea) throw new UserError("That idea is no longer in your list. Reload to see your ideas.");
  const script = await writer.writeScript(await creatorContext(db, userId), {
    ...ideaStory(idea),
    fit: idea.fit,
  });
  const written = script.parts.map(withinLimits).filter(saysSomething).slice(0, MAX_PARTS);
  if (!written.length) throw new UserError("No script came back. Please try again.");

  return db.transaction(async (tx) => {
    // Only now, so that an idea whose script failed can still be rejected.
    await decideIdea(tx, userId, ideaId, "accepted", reason);
    // The idea may have been deleted meanwhile. The script is paid for, so it stays.
    const [kept] = await tx
      .select({ id: ideas.id })
      .from(ideas)
      .where(and(eq(ideas.id, ideaId), eq(ideas.userId, userId)))
      .for("key share");
    const title = script.title.trim().slice(0, MAX_TITLE) || idea.hook;
    const [reel] = await tx
      .insert(reels)
      .values({ userId, ideaId: kept?.id ?? null, title })
      .returning({ id: reels.id });
    await tx
      .insert(parts)
      .values(written.map((part, position) => ({ ...part, position, reelId: reel!.id })));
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

/** Replaces a part's text, but only the version the change was based on. */
async function replaceText(
  db: Db,
  userId: string,
  { partId, version }: PartVersion,
  text: PartText,
  edit: { source: "user" } | { source: "rewrite"; request: string },
  outdated: string,
): Promise<number> {
  return changePart(db, userId, partId, async (tx, part) => {
    const [before, after] = [partText(part), partText(text)];
    if (sameText(before, after)) return part.version;
    if (part.version !== version) throw new OutdatedError(outdated);
    await tx
      .update(parts)
      .set({ ...after, version: version + 1 })
      .where(eq(parts.id, partId));
    await tx.insert(scriptEdits).values({ userId, before, after, ...edit });
    return version + 1;
  });
}

export type PartVersion = { partId: string; version: number };

function checkTyped(text: PartText) {
  if (!saysSomething(text))
    throw new UserError("Write what to say, or what to film if nobody speaks.");
  if (text.targetSeconds < 1 || text.targetSeconds > MAX_PART_SECONDS)
    throw new UserError(`A part can be 1 to ${MAX_PART_SECONDS} seconds long.`);
}

/** Returns the version that is now saved. */
export async function savePart(db: Db, userId: string, part: PartVersion, text: PartText) {
  checkTyped(text);
  const outdated =
    "This part was changed somewhere else, so nothing was saved. What you typed is still here. Save again to replace the other change, or drop what you typed to see it.";
  return replaceText(db, userId, part, text, { source: "user" }, outdated);
}

/**
 * Adds a part at the end of the reel that the part `besides` is in. The page makes up the new ID, so
 * a request that is sent again can't add the part twice.
 */
export async function addPart(
  db: Db,
  userId: string,
  { id, besides }: { id: string; besides: string },
  text: PartText,
) {
  checkTyped(text);
  await changePart(db, userId, besides, async (tx, { reelId }, siblings) => {
    const earlier = siblings.find((sibling) => sibling.id === id);
    if (earlier && sameText(earlier, text)) return;
    if (earlier)
      throw new UserError(
        "This part was already added. Change it in the list above, or drop what you typed here.",
      );
    if (siblings.length >= MAX_PARTS)
      throw new UserError(`A reel can have at most ${MAX_PARTS} parts.`);
    const position = siblings.at(-1)!.position + 1;
    await tx.insert(parts).values({ id, reelId, position, ...partText(text) });
  });
}

/** The newest rewrites that came up with exactly these texts. Edits don't say which part they were. */
const rewritesInto = (db: Db, userId: string, texts: PartText[]) =>
  db.query.scriptEdits.findMany({
    where: and(
      eq(scriptEdits.userId, userId),
      eq(scriptEdits.source, "rewrite"),
      inArray(scriptEdits.after, texts.map(partText)),
    ),
    orderBy: desc(scriptEdits.createdAt),
  });

/** The IDs of the parts that still read as a rewrite left them, so that it can be undone. */
export async function rewrittenParts(db: Db, userId: string, own: Part[]): Promise<Set<string>> {
  const rewrites = await rewritesInto(db, userId, own);
  const undoable = own.filter((part) => rewrites.some(({ after }) => sameText(after, part)));
  return new Set(undoable.map((part) => part.id));
}

/**
 * Counts as the user's own edit, so that later scripts learn they didn't like the rewrite. `shown` is
 * what the page's fields hold. Typing among it would be lost, so then nothing is undone.
 */
export async function undoRewrite(db: Db, userId: string, part: PartVersion, shown: PartText) {
  const [found] = await db
    .select({ part: parts })
    .from(parts)
    .innerJoin(reels, eq(parts.reelId, reels.id))
    .where(and(eq(parts.id, part.partId), eq(reels.userId, userId)));
  if (!found) throw new UserError("That part no longer exists.");
  const [rewrite] = await rewritesInto(db, userId, [found.part]);
  if (!rewrite) throw new UserError("There is no rewrite to undo. The part was changed since.");
  const outdated = "This part was changed somewhere else, so the rewrite wasn't undone.";
  if (found.part.version !== part.version) throw new OutdatedError(outdated);
  if (!sameText(shown, found.part))
    throw new UserError("Save what you typed or drop it first. Undoing the rewrite would lose it.");
  await replaceText(db, userId, part, rewrite.before, { source: "user" }, outdated);
}

export const rewritePart = (
  db: Db,
  userId: string,
  part: PartVersion,
  request: string,
  writer: Writer,
) =>
  oneAtATime(db, userId, async () => {
    const [row] = await db
      .select({ reelId: parts.reelId })
      .from(parts)
      .innerJoin(reels, eq(parts.reelId, reels.id))
      .where(and(eq(parts.id, part.partId), eq(reels.userId, userId)));
    const script = row && (await getReel(db, userId, row.reelId));
    if (!script) throw new UserError("That part no longer exists.");
    const rewritten = withinLimits(
      await writer.rewritePart(
        await creatorContext(db, userId),
        { title: script.reel.title, parts: script.parts.map(partText) },
        script.parts.findIndex(({ id }) => id === part.partId),
        request,
      ),
    );
    if (!saysSomething(rewritten)) throw new UserError("No rewrite came back. Please try again.");
    const outdated =
      "This part was changed somewhere else during the rewrite, so the rewrite was dropped. Reload to see the change.";
    await replaceText(db, userId, part, rewritten, { source: "rewrite", request }, outdated);
  });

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
    await storage.deletePrefix(folders.part(userId, part.reelId, part.id));
  });
}

export async function deleteReel(db: Db, storage: Storage, userId: string, reelId: string) {
  await db.transaction(async (tx) => {
    const [deleted] = await tx
      .delete(reels)
      .where(and(eq(reels.id, reelId), eq(reels.userId, userId)))
      .returning({ id: reels.id });
    if (deleted) await storage.deletePrefix(folders.reel(userId, deleted.id));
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

const saysSomething = (part: PartText) => Boolean(part.words || part.shot);

/** The most a person can type in each field. */
export const MAX_LENGTH = { words: 2000, shot: 1000, framing: 1000 };

/** What the app writes itself is brought within the limits instead of refused. */
const withinLimits = (part: PartText): PartText => ({
  words: part.words.trim().slice(0, MAX_LENGTH.words),
  shot: part.shot.trim().slice(0, MAX_LENGTH.shot),
  framing: part.framing.trim().slice(0, MAX_LENGTH.framing),
  targetSeconds: Math.min(Math.max(Math.round(part.targetSeconds), 1), MAX_PART_SECONDS),
});
