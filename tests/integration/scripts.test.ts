import { afterAll, expect, test } from "vitest";
import { eq } from "drizzle-orm";
import { connect, type Db } from "@/db/client";
import { scriptEdits } from "@/db/schema";
import { addTypedIdea, creatorContext, decideIdea, listIdeas, suggestIdeas } from "@/server/ideas";
import {
  createReel,
  deletePart,
  deleteReel,
  getReel,
  listReels,
  movePart,
  rewritePart,
  savePart,
} from "@/server/scripts";
import { fakeWriter } from "@/server/writer/fake";
import { testDatabaseUrl } from "../support/database";
import { temporaryStorage } from "../support/media";
import { createUser } from "../support/users";

const { db, close } = connect(testDatabaseUrl);
afterAll(close);
const storage = await temporaryStorage();

async function start(database: Db) {
  const { id: userId } = await createUser(database);
  const idea = await addTypedIdea(database, userId, "My hook");
  const reelId = await createReel(database, userId, idea, fakeWriter);
  const read = async () => (await getReel(database, userId, reelId))!.parts;
  return { userId, reelId, read };
}

const text = { words: "New words", shot: "Desk", framing: "Close", targetSeconds: 5 };

test("a script needs an accepted idea of your own", async () => {
  const [owner, stranger] = [await createUser(db), await createUser(db)];
  await suggestIdeas(db, owner.id, fakeWriter);
  const [idea] = await listIdeas(db, owner.id, "pending");
  await expect(createReel(db, owner.id, idea!.id, fakeWriter)).rejects.toThrow("saved ideas");
  await decideIdea(db, owner.id, idea!.id, "accepted", null);
  await expect(createReel(db, stranger.id, idea!.id, fakeWriter)).rejects.toThrow("saved ideas");
  await createReel(db, owner.id, idea!.id, fakeWriter);
  expect(await listReels(db, owner.id)).toMatchObject([{ title: idea!.hook }]);
});

test("a script with odd lengths is brought within limits, and an empty one refused", async () => {
  const { id } = await createUser(db);
  const idea = await addTypedIdea(db, id, "Hook");
  const answer = (targetSeconds: number[]) => ({
    ...fakeWriter,
    writeScript: async () => ({
      title: "",
      parts: targetSeconds.map((seconds) => ({ ...text, targetSeconds: seconds })),
    }),
  });
  await expect(createReel(db, id, idea, answer([]))).rejects.toThrow("No script came back");
  const reel = await getReel(db, id, await createReel(db, id, idea, answer([0, 500, 4.6])));
  expect(reel!.reel.title).toBe("Hook");
  expect(reel!.parts.map((part) => part.targetSeconds)).toEqual([1, 90, 5]);
});

test("edits and rewrites are saved and remembered, and saving no change isn't an edit", async () => {
  const { userId, read } = await start(db);
  const part = (await read())[1]!;
  await savePart(db, userId, part.id, text);
  await savePart(db, userId, part.id, text);
  await rewritePart(db, userId, part.id, "warmer", fakeWriter);
  expect((await read())[1]).toMatchObject({ words: "Rewritten: warmer", shot: "Desk" });

  const { scriptEdits: edits } = await creatorContext(db, userId);
  expect(edits).toMatchObject([
    { byCreator: false, request: "warmer", before: text },
    { byCreator: true, request: null, before: { words: "Here is what changed." }, after: text },
  ]);
});

test("a part needs something to say or film, and a sensible length", async () => {
  const { userId, read } = await start(db);
  const id = (await read())[0]!.id;
  await expect(savePart(db, userId, id, { ...text, words: "", shot: "" })).rejects.toThrow("Write");
  for (const targetSeconds of [0, 91])
    await expect(savePart(db, userId, id, { ...text, targetSeconds })).rejects.toThrow("1 to 90");
  await savePart(db, userId, id, { ...text, words: "" });
});

test("parts move within the reel and stop at the ends", async () => {
  const { userId, read } = await start(db);
  const [a, b, c] = (await read()).map((part) => part.id) as [string, string, string];
  const order = async () => (await read()).map((part) => part.id);
  await movePart(db, userId, c, -1);
  expect(await order()).toEqual([a, c, b]);
  await movePart(db, userId, a, -1);
  await movePart(db, userId, b, 1);
  expect(await order()).toEqual([a, c, b]);
  await Promise.all([movePart(db, userId, a, 1), movePart(db, userId, b, -1)]);
  expect(new Set((await read()).map((part) => part.position)).size).toBe(3);
});

test("the last part can't be deleted", async () => {
  const { userId, read } = await start(db);
  const [first, ...rest] = await read();
  for (const part of rest) await deletePart(db, storage, userId, part.id, 0);
  await expect(deletePart(db, storage, userId, first!.id, 0)).rejects.toThrow("at least one part");
});

test("nobody can read or change someone else's reel", async () => {
  const { userId, reelId, read } = await start(db);
  const { id: stranger } = await createUser(db);
  const before = await read();
  const part = before[0]!.id;
  expect(await getReel(db, stranger, reelId)).toBeNull();
  await expect(savePart(db, stranger, part, text)).rejects.toThrow("no longer exists");
  await expect(rewritePart(db, stranger, part, "", fakeWriter)).rejects.toThrow("no longer exists");
  await expect(movePart(db, stranger, part, 1)).rejects.toThrow("no longer exists");
  await expect(deletePart(db, storage, stranger, part, 0)).rejects.toThrow("no longer exists");
  await deleteReel(db, storage, stranger, reelId);
  expect(await read()).toEqual(before);

  await deleteReel(db, storage, userId, reelId);
  expect(await getReel(db, userId, reelId)).toBeNull();
  expect(await db.$count(scriptEdits, eq(scriptEdits.userId, stranger))).toBe(0);
});
