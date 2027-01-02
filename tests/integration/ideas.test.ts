import { eq } from "drizzle-orm";
import { afterAll, expect, test, vi } from "vitest";
import { connect } from "@/db/client";
import { users } from "@/db/schema";
import {
  addTypedIdea,
  creatorContext,
  decideIdea,
  deleteIdea,
  listIdeas,
  suggestIdeas,
} from "@/server/ideas";
import { isWorking } from "@/server/one-at-a-time";
import { getProfile, saveProfile } from "@/server/profiles";
import { createReel, getReel } from "@/server/scripts";
import { testDatabaseUrl } from "../support/database";
import { fakeWriter } from "../support/fake-writer";
import { answers, createUser } from "../support/users";

const { db, close } = connect(testDatabaseUrl);
afterAll(close);

test("later suggestions are told what each idea was about, what was decided and why", async () => {
  const { id } = await createUser(db);
  await suggestIdeas(db, id, fakeWriter);
  const [first, second, ...rest] = await listIdeas(db, id, "pending");
  await decideIdea(db, id, first!.id, "accepted", null);
  await decideIdea(db, id, second!.id, "rejected", "too salesy");

  const suggest = vi.fn(fakeWriter.suggestIdeas);
  await suggestIdeas(db, id, { ...fakeWriter, suggestIdeas: suggest });
  const context = suggest.mock.calls[0]![0];
  expect(context.decidedIdeas).toEqual(
    expect.arrayContaining([
      { hook: first!.hook, about: first!.about, accepted: true, reason: null },
      { hook: second!.hook, about: second!.about, accepted: false, reason: "too salesy" },
    ]),
  );
  expect(second!.about).toContain("Sample story");
  expect(context.undecidedIdeas).toHaveLength(rest.length);
  expect(context.undecidedIdeas).toEqual(
    expect.arrayContaining(rest.map(({ hook, about }) => ({ hook, about }))),
  );
  expect((await getProfile(db, id)).tasteSummary).toContain(first!.hook);
});

test("ideas are asked for with the whole survey, and keep what the reel is about", async () => {
  const { id } = await createUser(db);
  await saveProfile(db, id, answers);
  const suggest = vi.fn(fakeWriter.suggestIdeas);
  await suggestIdeas(db, id, { ...fakeWriter, suggestIdeas: suggest });
  expect(suggest.mock.calls[0]![0]).toMatchObject({ profile: answers, pastReels: [] });
  const saved = await listIdeas(db, id, "pending");
  expect(saved.map((idea) => idea.about)).toContain("Sample story number 1");
});

test("a typed idea is remembered as what a reel is about, not as an opening line", async () => {
  const { id } = await createUser(db);
  await addTypedIdea(db, id, "My first tournament");
  expect((await creatorContext(db, id)).decidedIdeas).toEqual([
    { hook: "", about: "My first tournament", accepted: true, reason: null },
  ]);
});

test("no taste is claimed before the first decision", async () => {
  const { id } = await createUser(db);
  const guessing = {
    ...fakeWriter,
    suggestIdeas: async () => ({
      tasteSummary: "Likes chess",
      ideas: [{ hook: "Hook", about: "", fit: "" }],
    }),
  };
  await suggestIdeas(db, id, guessing);
  expect((await getProfile(db, id)).tasteSummary).toBe("");
  const [idea] = await listIdeas(db, id, "pending");
  await decideIdea(db, id, idea!.id, "accepted", null);
  await suggestIdeas(db, id, guessing);
  expect((await getProfile(db, id)).tasteSummary).toBe("Likes chess");
});

test("a taste summary is never longer than the profile page can save", async () => {
  const { id } = await createUser(db);
  await addTypedIdea(db, id, "Something I like");
  const wordy = {
    ...fakeWriter,
    suggestIdeas: async () => ({
      tasteSummary: "a".repeat(2500),
      ideas: [{ hook: "Hook", about: "", fit: "" }],
    }),
  };
  await suggestIdeas(db, id, wordy);
  expect((await getProfile(db, id)).tasteSummary).toHaveLength(2000);
});

test("an edited taste summary is never overwritten", async () => {
  const { id } = await createUser(db);
  await saveProfile(db, id, answers, { shown: "", text: "Mine" });
  await addTypedIdea(db, id, "Something I like");
  await suggestIdeas(db, id, fakeWriter);
  expect((await getProfile(db, id)).tasteSummary).toBe("Mine");
});

test("a decision counts once", async () => {
  const { id } = await createUser(db);
  await suggestIdeas(db, id, fakeWriter);
  const [idea] = await listIdeas(db, id, "pending");
  await decideIdea(db, id, idea!.id, "accepted", null);
  await decideIdea(db, id, idea!.id, "rejected", null);
  expect(await listIdeas(db, id, "accepted")).toHaveLength(1);
  expect(await listIdeas(db, id, "rejected")).toHaveLength(0);
});

test("nobody can decide on, or see, someone else's idea", async () => {
  const [owner, stranger] = [await createUser(db), await createUser(db)];
  await suggestIdeas(db, owner.id, fakeWriter);
  const [idea] = await listIdeas(db, owner.id, "pending");
  await decideIdea(db, stranger.id, idea!.id, "rejected", null);
  expect(await listIdeas(db, owner.id, "pending")).toHaveLength(5);
  expect((await creatorContext(db, stranger.id)).undecidedIdeas).toEqual([]);
});

test("undecided ideas can't pile up", async () => {
  const { id } = await createUser(db);
  for (let i = 0; i < 3; i++) await suggestIdeas(db, id, fakeWriter);
  await expect(suggestIdeas(db, id, fakeWriter)).rejects.toThrow("Film, save or reject some");
});

test("an empty answer or idea says so", async () => {
  const { id } = await createUser(db);
  const empty = { ...fakeWriter, suggestIdeas: async () => ({ tasteSummary: "", ideas: [] }) };
  await expect(suggestIdeas(db, id, empty)).rejects.toThrow("No new ideas");
  await expect(addTypedIdea(db, id, "")).rejects.toThrow("Type your idea");
});

test("typing the same idea again doesn't save it twice", async () => {
  const { id } = await createUser(db);
  expect(await addTypedIdea(db, id, "Same")).toBe(await addTypedIdea(db, id, "Same"));
  expect(await listIdeas(db, id, "accepted")).toHaveLength(1);
});

test("a second request while Gemini is working is turned away, and works afterwards", async () => {
  const { id } = await createUser(db);
  const [first, second] = await Promise.allSettled([
    suggestIdeas(db, id, fakeWriter),
    suggestIdeas(db, id, fakeWriter),
  ]);
  expect([first.status, second.status].sort()).toEqual(["fulfilled", "rejected"]);
  expect(await listIdeas(db, id, "pending")).toHaveLength(5);

  const failing = { ...fakeWriter, suggestIdeas: () => Promise.reject(new Error("down")) };
  await expect(suggestIdeas(db, id, failing)).rejects.toThrow("down");
  await suggestIdeas(db, id, fakeWriter);
  expect(await listIdeas(db, id, "pending")).toHaveLength(10);
});

test("a claim left behind by a crash runs out", async () => {
  const { id } = await createUser(db);
  const reload = async () => (await db.query.users.findFirst({ where: eq(users.id, id) }))!;
  expect(isWorking(await reload())).toBe(false);
  const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);
  await db
    .update(users)
    .set({ busySince: minutesAgo(1) })
    .where(eq(users.id, id));
  await expect(suggestIdeas(db, id, fakeWriter)).rejects.toThrow("Still working");
  expect(isWorking(await reload())).toBe(true);
  await db
    .update(users)
    .set({ busySince: minutesAgo(11) })
    .where(eq(users.id, id));
  expect(isWorking(await reload())).toBe(false);
  await suggestIdeas(db, id, fakeWriter);
});

test("a deleted idea is forgotten, and the reel made from it stays", async () => {
  const { id } = await createUser(db);
  const idea = await addTypedIdea(db, id, "My first tournament");
  const reelId = await createReel(db, id, idea, fakeWriter);
  const { id: stranger } = await createUser(db);
  await deleteIdea(db, stranger, idea);
  expect(await listIdeas(db, id, "accepted")).toHaveLength(1);

  await deleteIdea(db, id, idea);
  await deleteIdea(db, id, idea);
  expect((await creatorContext(db, id)).decidedIdeas).toEqual([]);
  expect((await getReel(db, id, reelId))!.reel.ideaId).toBeNull();
});

test("a rejected idea can't be deleted, because it keeps the next ideas away from it", async () => {
  const { id } = await createUser(db);
  await suggestIdeas(db, id, fakeWriter);
  const [idea] = await listIdeas(db, id, "pending");
  await decideIdea(db, id, idea!.id, "rejected", null);
  await deleteIdea(db, id, idea!.id);
  expect(await listIdeas(db, id, "rejected")).toHaveLength(1);
});

test("an idea deleted while its script is written doesn't cost the script", async () => {
  const { id } = await createUser(db);
  const idea = await addTypedIdea(db, id, "My first tournament");
  const reelId = await createReel(db, id, idea, {
    ...fakeWriter,
    writeScript: async (...args) => {
      await deleteIdea(db, id, idea);
      return fakeWriter.writeScript(...args);
    },
  });
  expect((await getReel(db, id, reelId))!.reel.ideaId).toBeNull();
});
