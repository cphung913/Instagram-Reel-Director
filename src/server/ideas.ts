import { and, desc, eq, ne } from "drizzle-orm";
import type { Db } from "@/db/client";
import { ideas, profiles, scriptEdits, type Idea } from "@/db/schema";
import { MAX_TASTE } from "@/survey";
import { UserError } from "./errors";
import { oneAtATime } from "./one-at-a-time";
import { aboutReel, getPastReels, getProfile, surveyAnswers } from "./profiles";
import type { CreatorContext, IdeaStory, Writer } from "./writer";

const BATCH = 5;
/** Asking for more costs money, so undecided ideas can't pile up without end. */
const MAX_UNDECIDED = 15;
const REMEMBERED = 60;
const EDITS_REMEMBERED = 20;

export const listIdeas = (db: Db, userId: string, status: Idea["status"]) =>
  db.query.ideas.findMany({
    where: and(eq(ideas.userId, userId), eq(ideas.status, status)),
    orderBy: desc(ideas.createdAt),
  });

/** An idea as Gemini is told about it. What the user typed is saved as the hook, but isn't one. */
export const ideaStory = ({ source, hook, about }: Idea): IdeaStory =>
  source === "typed" ? { hook: "", about: hook } : { hook, about };

export async function creatorContext(db: Db, userId: string): Promise<CreatorContext> {
  const [profile, reels, decided, undecided, edits] = await Promise.all([
    getProfile(db, userId),
    getPastReels(db, userId),
    db.query.ideas.findMany({
      where: and(eq(ideas.userId, userId), ne(ideas.status, "pending")),
      orderBy: desc(ideas.decidedAt),
      limit: REMEMBERED,
    }),
    listIdeas(db, userId, "pending"),
    db.query.scriptEdits.findMany({
      where: eq(scriptEdits.userId, userId),
      orderBy: desc(scriptEdits.createdAt),
      limit: EDITS_REMEMBERED,
    }),
  ]);
  return {
    profile: surveyAnswers(profile),
    tasteSummary: profile.tasteSummary,
    pastReels: reels.map(aboutReel),
    decidedIdeas: decided.map((idea) => ({
      ...ideaStory(idea),
      accepted: idea.status === "accepted",
      reason: idea.decisionReason,
    })),
    undecidedIdeas: undecided.map(ideaStory),
    scriptEdits: edits.map(({ source, request, before, after }) => ({
      byCreator: source === "user",
      request,
      before,
      after,
    })),
  };
}

export const suggestIdeas = (db: Db, userId: string, writer: Writer) =>
  oneAtATime(db, userId, () => suggest(db, userId, writer));

async function suggest(db: Db, userId: string, writer: Writer) {
  const context = await creatorContext(db, userId);
  if (context.undecidedIdeas.length >= MAX_UNDECIDED)
    throw new UserError(
      "Film, save or reject some of these first, so the next ideas can learn from it.",
    );
  const { ideas: suggested, ...answer } = await writer.suggestIdeas(context, BATCH);
  // With nothing decided there is no taste yet, only the model repeating the survey.
  const tasteSummary = context.decidedIdeas.length
    ? answer.tasteSummary.trim().slice(0, MAX_TASTE)
    : "";
  if (!suggested.length) throw new UserError("No new ideas came back. Please try again.");

  await db.transaction(async (tx) => {
    await tx
      .insert(ideas)
      .values(suggested.map((idea) => ({ ...idea, userId, source: "suggested" as const })));
    if (tasteSummary)
      await tx
        .update(profiles)
        .set({ tasteSummary })
        .where(and(eq(profiles.userId, userId), eq(profiles.tasteEdited, false)));
  });
}

/** Deciding twice changes nothing, so a double tap is harmless. */
export async function decideIdea(
  db: Pick<Db, "update">,
  userId: string,
  ideaId: string,
  decision: "accepted" | "rejected",
  reason: string | null,
) {
  await db
    .update(ideas)
    .set({ status: decision, decisionReason: reason, decidedAt: new Date() })
    .where(and(eq(ideas.id, ideaId), eq(ideas.userId, userId), eq(ideas.status, "pending")));
}

/**
 * Forgets a saved idea for good, unlike rejecting one. Only saved ones, because rejected ideas keep
 * similar ones away.
 */
export async function deleteIdea(db: Db, userId: string, ideaId: string) {
  await db
    .delete(ideas)
    .where(and(eq(ideas.id, ideaId), eq(ideas.userId, userId), eq(ideas.status, "accepted")));
}

/** An idea the user typed counts as accepted: it says what they want to make. */
export async function addTypedIdea(db: Db, userId: string, hook: string): Promise<string> {
  if (!hook) throw new UserError("Type your idea first.");
  // Sending the same idea again, say after its script failed, doesn't save it twice.
  const saved = (await listIdeas(db, userId, "accepted")).find((idea) => idea.hook === hook);
  if (saved) return saved.id;
  const [idea] = await db
    .insert(ideas)
    .values({ userId, hook, source: "typed", status: "accepted", decidedAt: new Date() })
    .returning({ id: ideas.id });
  return idea!.id;
}
