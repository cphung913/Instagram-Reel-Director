import { eq } from "drizzle-orm";
import { afterAll, expect, test, vi } from "vitest";
import { connect } from "@/db/client";
import { profiles } from "@/db/schema";
import { InstagramError } from "@/server/instagram/live";
import {
  deleteAccount,
  getPastReels,
  getProfile,
  importPastReels,
  saveProfile,
  surveyFrom,
  surveyDone,
} from "@/server/profiles";
import { testDatabaseUrl } from "../support/database";
import { fakeInstagram, PAST_REELS } from "../support/fake-instagram";
import { fakeWriter } from "../support/fake-writer";
import { temporaryStorage } from "../support/media";
import { answers, createUser, encryptionKey } from "../support/users";

const { db, close } = connect(testDatabaseUrl);
afterAll(close);

const storage = await temporaryStorage();
const services = {
  instagram: fakeInstagram,
  writer: fakeWriter,
  encryptionKey,
};

test("reading reels stores them once and drafts a profile", async () => {
  const user = await createUser(db);
  const draftProfile = vi.fn(fakeWriter.draftProfile);
  await importPastReels(db, user, { ...services, writer: { ...fakeWriter, draftProfile } });
  // Nothing that identifies the account or the post goes to Gemini.
  const [sent] = draftProfile.mock.calls[0]!;
  expect(Object.keys(sent[0]!)).toEqual(["caption", "postedAt", "results"]);
  expect(await importPastReels(db, user, services)).toEqual({ count: 3, refused: [] });
  expect(await getPastReels(db, user.id)).toHaveLength(3);
  expect(await getProfile(db, user.id)).toMatchObject({
    topics: expect.stringContaining("desk habits"),
    confirmed: false,
  });
});

test("reels are not read a second time while the first is going on", async () => {
  const user = await createUser(db);
  const recentReels = vi.fn(async () => {
    await expect(importPastReels(db, user, services)).rejects.toThrow("Still working");
    return { reels: PAST_REELS, refused: [] };
  });
  await importPastReels(db, user, { ...services, instagram: { recentReels } });
  expect(recentReels).toHaveBeenCalledOnce();
  expect(await importPastReels(db, user, services)).toMatchObject({ count: 3 });
});

test("reels are read from the user's own account with their own token", async () => {
  const user = await createUser(db);
  const recentReels = vi.fn(async () => ({ reels: [], refused: [] }));
  await importPastReels(db, user, { ...services, instagram: { recentReels } });
  const account = { id: user.instagramId, accessToken: "token" };
  expect(recentReels).toHaveBeenCalledWith(account, expect.any(Number));
});

test("reading reels again leaves a confirmed profile alone", async () => {
  const user = await createUser(db);
  await saveProfile(db, user.id, answers);
  const draftProfile = vi.fn(fakeWriter.draftProfile);
  await importPastReels(db, user, { ...services, writer: { ...fakeWriter, draftProfile } });
  expect(draftProfile).not.toHaveBeenCalled();
  expect(await getProfile(db, user.id)).toMatchObject({ topics: "chess", confirmed: true });
});

const asForm = (filled: Record<string, string>) => {
  const form = new FormData();
  for (const [name, answer] of Object.entries(filled)) form.set(name, answer);
  return form;
};

test("a long answer fits, and one that doesn't is sent back naming the question", () => {
  const long = { ...answers, audienceQuestions: "a".repeat(3000) };
  expect(surveyFrom(asForm(long))).toEqual(long);
  expect(() => surveyFrom(asForm({ ...answers, audienceQuestions: "a".repeat(3001) }))).toThrow(
    "Please keep “What do they ask or get stuck on, and what do you tell them?” under 3000",
  );
});

test("a draft from past reels is never too long to save", async () => {
  const user = await createUser(db);
  const long = "a".repeat(4000);
  const writer = {
    ...fakeWriter,
    draftProfile: async () => ({ topics: long, audience: long, style: long }),
  };
  await importPastReels(db, user, { ...services, writer });
  const { topics, audience, style } = await getProfile(db, user.id);
  const drafted = { ...answers, topics, audience, style };
  await saveProfile(db, user.id, surveyFrom(asForm(drafted)));
  expect((await getProfile(db, user.id)).style).toHaveLength(3000);
});

test("a profile confirmed while the draft is being written wins", async () => {
  const user = await createUser(db);
  const slowWriter = {
    ...fakeWriter,
    draftProfile: async () => {
      await saveProfile(db, user.id, answers);
      return { topics: "draft", audience: "draft", style: "draft" };
    },
  };
  await importPastReels(db, user, { ...services, writer: slowWriter });
  expect((await getProfile(db, user.id)).topics).toBe("chess");
});

test("no reels, and an Instagram refusal, both leave room to fill it in by hand", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const user = await createUser(db);
  const none = { recentReels: async () => ({ reels: [], refused: [] }) };
  expect((await importPastReels(db, user, { ...services, instagram: none })).count).toBe(0);
  const refusing = { recentReels: () => Promise.reject(new InstagramError("Instagram said 400")) };
  await expect(importPastReels(db, user, { ...services, instagram: refusing })).rejects.toThrow(
    /Instagram said 400.*answer the questions yourself/,
  );
});

const taste = async (userId: string) => {
  const { tasteSummary, tasteEdited } = await getProfile(db, userId);
  return [tasteSummary, tasteEdited];
};

test("editing the taste summary keeps it, clearing it hands it back", async () => {
  const user = await createUser(db);
  await saveProfile(db, user.id, answers, { shown: "", text: "" });
  expect(await taste(user.id)).toEqual(["", false]);
  await saveProfile(db, user.id, answers, { shown: "", text: "No lists" });
  await saveProfile(db, user.id, answers, { shown: "No lists", text: "No lists" });
  expect(await taste(user.id)).toEqual(["No lists", true]);
  await saveProfile(db, user.id, answers, { shown: "No lists", text: "" });
  expect(await taste(user.id)).toEqual(["", false]);
});

test("saving from an old page neither undoes nor claims a newer summary", async () => {
  const user = await createUser(db);
  await saveProfile(db, user.id, answers, { shown: "", text: "No lists" });
  await saveProfile(db, user.id, answers, { shown: "Old", text: "Old" });
  await saveProfile(db, user.id, answers);
  expect(await taste(user.id)).toEqual(["No lists", true]);
  await db
    .update(profiles)
    .set({ tasteSummary: "New", tasteEdited: false })
    .where(eq(profiles.userId, user.id));
  await saveProfile(db, user.id, answers, { shown: "Old", text: "Old" });
  expect(await taste(user.id)).toEqual(["New", false]);
});

test("details Instagram refuses the second time are kept from the first", async () => {
  const user = await createUser(db);
  await importPastReels(db, user, services);
  const refused = {
    recentReels: async () => ({
      reels: PAST_REELS.map((reel) => ({ ...reel, caption: undefined, results: { saved: 1 } })),
      refused: ["captions", "views"],
    }),
  };
  expect(await importPastReels(db, user, { ...services, instagram: refused })).toEqual({
    count: 3,
    refused: ["captions", "views"],
  });
  const [reel] = await getPastReels(db, user.id);
  expect(reel!.caption).toContain("desk habits");
  expect(reel!.results).toMatchObject({ views: 48_200, saved: 1 });
});

test("no profile is made up from reels that Instagram shared nothing about", async () => {
  const user = await createUser(db);
  const draftProfile = vi.fn(fakeWriter.draftProfile);
  const empty = {
    recentReels: async () => ({
      reels: PAST_REELS.map((reel) => ({ ...reel, caption: undefined, results: {} })),
      refused: ["captions", "views"],
    }),
  };
  await expect(
    importPastReels(db, user, {
      ...services,
      instagram: empty,
      writer: { ...fakeWriter, draftProfile },
    }),
  ).rejects.toThrow("nothing about them");
  expect(draftProfile).not.toHaveBeenCalled();
});

test("an unfinished profile is refused", async () => {
  const user = await createUser(db);
  await expect(saveProfile(db, user.id, { ...answers, style: "" })).rejects.toThrow(
    "Please answer “How do you talk",
  );
  expect(surveyDone(await getProfile(db, user.id))).toBe(false);
});

test("an answer too thin to base ideas on is sent back, naming the question", async () => {
  const user = await createUser(db);
  const thin = { ...answers, background: "I go to the gym" };
  await expect(saveProfile(db, user.id, thin)).rejects.toThrow(
    "say a bit more under “What have you done yourself",
  );
  expect((await getProfile(db, user.id)).background).toBe("");
});

test("every answer is saved, and the optional ones can stay empty", async () => {
  const user = await createUser(db);
  await saveProfile(db, user.id, answers);
  expect(await getProfile(db, user.id)).toMatchObject(answers);
  await saveProfile(db, user.id, { ...answers, opinions: "", goal: "", filming: "", avoid: "" });
  expect(surveyDone(await getProfile(db, user.id))).toBe(true);
});

test("a profile saved before the survey grew has to be completed", async () => {
  const user = await createUser(db);
  await saveProfile(db, user.id, answers);
  await db
    .update(profiles)
    .set({ background: "", audienceQuestions: "" })
    .where(eq(profiles.userId, user.id));
  expect(surveyDone(await getProfile(db, user.id))).toBe(false);
});

test("deleting an account takes everything with it, and nobody else's", async () => {
  const [user, other] = [await createUser(db), await createUser(db)];
  await importPastReels(db, user, services);
  await importPastReels(db, other, services);
  await deleteAccount(db, storage, user.id);
  expect(await getPastReels(db, user.id)).toEqual([]);
  expect(await getPastReels(db, other.id)).toHaveLength(3);
});
