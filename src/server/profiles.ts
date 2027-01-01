import { and, desc, eq, gte, notInArray, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { pastReels, profiles, users, type PastReelRow, type Profile, type User } from "@/db/schema";
import { MAX_ANSWER, QUESTIONS } from "@/survey";
import { decrypt } from "./crypto";
import { UserError } from "./errors";
import { text } from "./fields";
import { logError } from "./log";
import type { Instagram } from "./instagram";
import { InstagramError, type Reason } from "./instagram/errors";
import { oneAtATime } from "./one-at-a-time";
import { folders } from "./storage/keys";
import type { Storage } from "./storage/types";
import type { ProfileText, Writer } from "./writer";

const REELS_READ = 20;

/** What to do when reading reels fails. */
function adviceFor(error: unknown): string {
  if (!(error instanceof InstagramError))
    return "Something went wrong in this app, and the website's log says what. Signing out and in again may fix it.";
  const advice: Partial<Record<Reason, string>> = {
    limit: "Instagram is limiting how often this app can ask. Wait an hour and try again.",
    busy: "Instagram didn't answer. Try again in a minute.",
    access: "This app's access has ended. Sign out and in again to renew it.",
    permission:
      "Instagram says this app isn't allowed to see them. Sign out and in again, and allow everything Meta asks for.",
  };
  return advice[error.reason] ?? "What Instagram said is in the website's log. Try again later.";
}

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

/** The survey, without what else a profile holds. */
export const surveyAnswers = (profile: ProfileText): ProfileText => ({
  topics: profile.topics,
  background: profile.background,
  audience: profile.audience,
  audienceQuestions: profile.audienceQuestions,
  style: profile.style,
  opinions: profile.opinions,
  goal: profile.goal,
  filming: profile.filming,
  avoid: profile.avoid,
});

/** Reads the survey from its form. An answer that is too long is sent back with its question. */
export function surveyFrom(form: FormData): ProfileText {
  const typed = QUESTIONS.map(({ name, label }) => [name, text(form, name, MAX_ANSWER, label)]);
  return surveyAnswers(Object.fromEntries(typed) as ProfileText);
}

const unanswered = (answers: ProfileText) =>
  QUESTIONS.find(({ name, atLeast }) => answers[name].length < atLeast);

/** False for a new profile, and for one saved before the survey asked what it asks now. */
export const surveyDone = (profile: Profile) => profile.confirmed && !unanswered(profile);

/** The part of a past reel that Gemini is given. */
export const aboutReel = ({ caption, postedAt, results }: PastReelRow) => ({
  caption,
  postedAt,
  results,
});

type ImportServices = {
  instagram: Pick<Instagram, "recentReels">;
  writer: Writer;
  encryptionKey: string;
};

/** Reads recent reels, then drafts a profile unless the user has already confirmed one. */
export async function importPastReels(
  db: Db,
  user: User,
  services: ImportServices,
): Promise<{ count: number; refused: string[] }> {
  return oneAtATime(db, user.id, () => readAndDraft(db, user, services));
}

async function readAndDraft(
  db: Db,
  user: User,
  services: ImportServices,
): Promise<{ count: number; refused: string[] }> {
  let found, listedAll, refused, problem;
  try {
    const accessToken = decrypt(user.accessTokenEncrypted, services.encryptionKey);
    const account = { id: user.instagramId, accessToken };
    ({
      reels: found,
      listedAll,
      refused,
      problem,
    } = await services.instagram.recentReels(account, REELS_READ));
  } catch (error) {
    logError("Reading past reels failed", error);
    throw new UserError(
      `Your reels couldn't be read. ${adviceFor(error)} You can also answer the questions yourself.`,
    );
  }
  if (problem) logError("Instagram refused some details of past reels", problem);

  // What Instagram no longer lists was deleted there. Older reels than the last one listed are
  // only out of reach, so they stay.
  const oldest = found.at(-1)?.postedAt;
  if (listedAll || oldest)
    await db.delete(pastReels).where(
      and(
        eq(pastReels.userId, user.id),
        notInArray(
          pastReels.instagramMediaId,
          found.map(({ id }) => id),
        ),
        listedAll ? undefined : gte(pastReels.postedAt, oldest!),
      ),
    );
  if (!found.length) return { count: 0, refused };
  if (refused.length && found.every((reel) => !reel.caption && !Object.keys(reel.results).length))
    throw new UserError(
      `Instagram listed ${found.length} reels but shared nothing about them. ${problem ? adviceFor(problem) : "It gave no reason. Try again later."} You can also answer the questions yourself.`,
    );

  await db
    .insert(pastReels)
    .values(found.map(({ id, ...reel }) => ({ ...reel, userId: user.id, instagramMediaId: id })))
    .onConflictDoUpdate({
      target: [pastReels.userId, pastReels.instagramMediaId],
      // Instagram can refuse some of the details, which must not erase what is known.
      set: {
        caption: sql`coalesce(excluded.caption, ${pastReels.caption})`,
        results: sql`${pastReels.results} || excluded.results`,
      },
    });

  if (!(await getProfile(db, user.id)).confirmed) {
    const { topics, audience, style } = await services.writer.draftProfile(
      (await getPastReels(db, user.id)).map(aboutReel),
    );
    const fits = (answer: string) => answer.trim().slice(0, MAX_ANSWER);
    // Checked again here, in case the user confirmed their own words meanwhile.
    await db
      .update(profiles)
      .set({ topics: fits(topics), audience: fits(audience), style: fits(style) })
      .where(and(eq(profiles.userId, user.id), eq(profiles.confirmed, false)));
  }
  return { count: found.length, refused };
}

/**
 * `taste` carries the summary as the form first showed it. Only a difference from that is the
 * user's edit, so saving from an old page can't undo or claim a newer summary.
 */
export async function saveProfile(
  db: Db,
  userId: string,
  input: ProfileText,
  taste?: { shown: string; text: string },
) {
  const missing = unanswered(input);
  if (missing)
    throw new UserError(
      input[missing.name]
        ? `Please say a bit more under “${missing.label}” Ideas can only be as specific as your answers.`
        : `Please answer “${missing.label}”`,
    );
  await getProfile(db, userId);
  await db
    .update(profiles)
    .set({
      ...input,
      confirmed: true,
      ...(taste &&
        taste.text !== taste.shown && {
          tasteSummary: taste.text,
          // Clearing the summary hands it back to the app to write.
          tasteEdited: taste.text !== "",
        }),
    })
    .where(eq(profiles.userId, userId));
}

export async function deleteAccount(db: Db, storage: Storage, userId: string) {
  await db.transaction(async (tx) => {
    await tx.delete(users).where(eq(users.id, userId));
    await storage.deletePrefix(folders.user(userId));
  });
}
