import { afterAll, expect, test, vi } from "vitest";
import { connect } from "@/db/client";
import { addTypedIdea, creatorContext, decideIdea, listIdeas, suggestIdeas } from "@/server/ideas";
import { getProfile, saveProfile } from "@/server/profiles";
import { fakeWriter } from "@/server/writer/fake";
import { testDatabaseUrl } from "../support/database";
import { createUser } from "../support/users";

const { db, close } = connect(testDatabaseUrl);
afterAll(close);

test("later suggestions are told what was accepted, rejected and why", async () => {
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
      { hook: first!.hook, accepted: true, reason: null },
      { hook: second!.hook, accepted: false, reason: "too salesy" },
    ]),
  );
  expect(context.undecidedHooks.sort()).toEqual(rest.map((idea) => idea.hook).sort());
  expect((await getProfile(db, id)).tasteSummary).toContain(first!.hook);
});

test("an edited taste summary is never overwritten", async () => {
  const { id } = await createUser(db);
  const profile = { topics: "a", audience: "b", style: "c", tasteSummary: "Mine" };
  await saveProfile(db, id, profile);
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
  expect((await creatorContext(db, stranger.id)).undecidedHooks).toEqual([]);
});

test("undecided ideas can't pile up", async () => {
  const { id } = await createUser(db);
  for (let i = 0; i < 3; i++) await suggestIdeas(db, id, fakeWriter);
  await expect(suggestIdeas(db, id, fakeWriter)).rejects.toThrow("Accept or reject some");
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
