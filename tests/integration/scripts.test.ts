import { randomUUID } from "node:crypto";
import { afterAll, expect, test, vi } from "vitest";
import { eq } from "drizzle-orm";
import { connect, type Db } from "@/db/client";
import { scriptEdits } from "@/db/schema";
import { addTypedIdea, creatorContext, decideIdea, listIdeas, suggestIdeas } from "@/server/ideas";
import {
  addPart,
  createReel,
  deletePart,
  deleteReel,
  getReel,
  listReels,
  movePart,
  rewritePart,
  rewrittenParts,
  savePart,
  undoRewrite,
} from "@/server/scripts";
import type { Writer } from "@/server/writer";
import { testDatabaseUrl } from "../support/database";
import { fakeWriter } from "../support/fake-writer";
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

test("a script needs an idea of your own that you didn't reject", async () => {
  const [owner, stranger] = [await createUser(db), await createUser(db)];
  await suggestIdeas(db, owner.id, fakeWriter);
  const [idea, rejected] = await listIdeas(db, owner.id, "pending");
  await decideIdea(db, owner.id, rejected!.id, "rejected", null);
  await expect(createReel(db, owner.id, rejected!.id, fakeWriter)).rejects.toThrow("no longer");
  await expect(createReel(db, stranger.id, idea!.id, fakeWriter)).rejects.toThrow("no longer");
  await createReel(db, owner.id, idea!.id, fakeWriter);
  expect(await listReels(db, owner.id)).toMatchObject([{ title: idea!.hook, step: "film" }]);
});

test("filming a new idea accepts it with its reason, but only once the script is there", async () => {
  const { id } = await createUser(db);
  await suggestIdeas(db, id, fakeWriter);
  const [idea] = await listIdeas(db, id, "pending");
  const failing = { ...fakeWriter, writeScript: () => Promise.reject(new Error("no answer")) };
  await expect(createReel(db, id, idea!.id, failing, "Fits me")).rejects.toThrow("no answer");
  expect(await listIdeas(db, id, "accepted")).toEqual([]);

  await createReel(db, id, idea!.id, fakeWriter, "Fits me");
  // Filming it again later doesn't replace why it was accepted.
  await createReel(db, id, idea!.id, fakeWriter);
  expect(await listIdeas(db, id, "accepted")).toMatchObject([
    { id: idea!.id, decisionReason: "Fits me", decidedAt: expect.any(Date) },
  ]);
});

test("a second script or rewrite is turned away while Gemini is writing", async () => {
  const { userId, reelId, read } = await start(db);
  const [part] = await read();
  const idea = await addTypedIdea(db, userId, "Another hook");
  const askAgain = async () => {
    await expect(createReel(db, userId, idea, fakeWriter)).rejects.toThrow("Still working");
    await expect(
      rewritePart(db, userId, { partId: part!.id, version: 1 }, "again", fakeWriter),
    ).rejects.toThrow("Still working");
  };
  const busyWriter: Writer = {
    ...fakeWriter,
    writeScript: async (...asked) => {
      await askAgain();
      return fakeWriter.writeScript(...asked);
    },
    rewritePart: async (...asked) => {
      await askAgain();
      return fakeWriter.rewritePart(...asked);
    },
  };
  await rewritePart(db, userId, { partId: part!.id, version: 1 }, "first", busyWriter);
  expect((await read())[0]!.words).toBe("Rewritten: first");
  const second = await createReel(db, userId, idea, busyWriter);
  expect((await listReels(db, userId)).map((reel) => reel.id)).toEqual([second, reelId]);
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
  const blank = { words: " ", shot: "", framing: "", targetSeconds: 3 };
  const blankWriter = { ...fakeWriter, writeScript: async () => ({ title: "", parts: [blank] }) };
  await expect(createReel(db, id, idea, blankWriter)).rejects.toThrow("No script came back");
  await expect(createReel(db, id, idea, answer([]))).rejects.toThrow("No script came back");
  const reel = await getReel(db, id, await createReel(db, id, idea, answer([0, 500, 4.6])));
  expect(reel!.reel.title).toBe("Hook");
  const wordy = {
    ...fakeWriter,
    writeScript: async () => ({ title: "t".repeat(900), parts: [text] }),
  };
  const long = await getReel(db, id, await createReel(db, id, idea, wordy));
  expect(long!.reel.title).toHaveLength(200);
  expect(reel!.parts.map((part) => part.targetSeconds)).toEqual([1, 90, 5]);
});

test("edits and rewrites are saved and remembered, and saving no change isn't an edit", async () => {
  const { userId, read } = await start(db);
  const part = (await read())[1]!;
  await savePart(db, userId, { partId: part.id, version: 1 }, text);
  await savePart(db, userId, { partId: part.id, version: 1 }, text);
  await rewritePart(db, userId, { partId: part.id, version: 2 }, "warmer", fakeWriter);
  expect((await read())[1]).toMatchObject({ words: "Rewritten: warmer", shot: "Desk" });

  const { scriptEdits: edits } = await creatorContext(db, userId);
  expect(edits).toMatchObject([
    { byCreator: false, request: "warmer", before: text },
    { byCreator: true, request: null, before: { words: "Here is what changed." }, after: text },
  ]);
});

test("a part needs something to say or film, and a sensible length", async () => {
  const { userId, read } = await start(db);
  const part = { partId: (await read())[0]!.id, version: 1 };
  await expect(savePart(db, userId, part, { ...text, words: "", shot: "" })).rejects.toThrow(
    "Write",
  );
  for (const targetSeconds of [0, 91])
    await expect(savePart(db, userId, part, { ...text, targetSeconds })).rejects.toThrow("1 to 90");
  await savePart(db, userId, part, { ...text, words: "" });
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
  await expect(savePart(db, stranger, { partId: part, version: 1 }, text)).rejects.toThrow(
    "no longer exists",
  );
  await expect(
    rewritePart(db, stranger, { partId: part, version: 1 }, "", fakeWriter),
  ).rejects.toThrow("no longer exists");
  await expect(movePart(db, stranger, part, 1)).rejects.toThrow("no longer exists");
  await expect(deletePart(db, storage, stranger, part, 0)).rejects.toThrow("no longer exists");
  await deleteReel(db, storage, stranger, reelId);
  expect(await read()).toEqual(before);

  await deleteReel(db, storage, userId, reelId);
  expect(await getReel(db, userId, reelId)).toBeNull();
  expect(await db.$count(scriptEdits, eq(scriptEdits.userId, stranger))).toBe(0);
});

test("a rewrite never replaces a change made while it was being written", async () => {
  const { userId, read } = await start(db);
  const part = { partId: (await read())[0]!.id, version: 1 };
  const slowWriter = {
    ...fakeWriter,
    rewritePart: async () => {
      await savePart(db, userId, part, text);
      return { ...text, words: "Rewritten" };
    },
  };
  await expect(rewritePart(db, userId, part, "", slowWriter)).rejects.toThrow(
    "rewrite was dropped",
  );
  expect((await read())[0]).toMatchObject(text);
});

test("saving from an old page is refused until the page has caught up", async () => {
  const { userId, read } = await start(db);
  const { id: partId, ...original } = (await read())[0]!;
  await savePart(db, userId, { partId, version: 1 }, text);
  const old = { ...original, shot: "Garden" };
  await expect(savePart(db, userId, { partId, version: 1 }, old)).rejects.toThrow("somewhere else");
  expect((await read())[0]).toMatchObject(text);
  expect(await savePart(db, userId, { partId, version: 2 }, old)).toBe(3);
});

test("a rewrite is kept within what a person could type, and a blank one is refused", async () => {
  const { userId, read } = await start(db);
  const part = { partId: (await read())[0]!.id, version: 1 };
  const answer = (words: string, shot: string) => ({
    ...fakeWriter,
    rewritePart: async () => ({ ...text, words, shot }),
  });
  await expect(rewritePart(db, userId, part, "", answer("", " "))).rejects.toThrow("No rewrite");
  await rewritePart(db, userId, part, "", answer("w".repeat(3000), "s".repeat(3000)));
  const [saved] = await read();
  expect([saved!.words.length, saved!.shot.length]).toEqual([2000, 1000]);
});

test("Gemini is told what a typed idea is about, not the account behind it", async () => {
  const { id } = await createUser(db);
  const writeScript = vi.fn(async () => ({ title: "", parts: [text] }));
  const idea = await addTypedIdea(db, id, "My first tournament");
  const reelId = await createReel(db, id, idea, { ...fakeWriter, writeScript });
  expect(writeScript).toHaveBeenCalledWith(expect.anything(), {
    hook: "",
    about: "My first tournament",
    fit: "",
  });
  expect((await getReel(db, id, reelId))!.reel.title).toBe("My first tournament");
});

test("a suggested idea's script is written from what the reel is about", async () => {
  const { id } = await createUser(db);
  await suggestIdeas(db, id, fakeWriter);
  const [idea] = await listIdeas(db, id, "pending");
  const writeScript = vi.fn(fakeWriter.writeScript);
  await createReel(db, id, idea!.id, { ...fakeWriter, writeScript });
  expect(idea!.about).toContain("Sample story");
  expect(writeScript.mock.calls[0]![1]).toEqual({
    hook: idea!.hook,
    about: idea!.about,
    fit: idea!.fit,
  });
});

test("a part is added at the end, once, however often the request arrives", async () => {
  const { userId, reelId, read } = await start(db);
  const before = await read();
  await movePart(db, userId, before[2]!.id, -1);
  const added = { id: randomUUID(), besides: before[0]!.id };
  await addPart(db, userId, added, text);
  await addPart(db, userId, added, text);
  const after = await read();
  expect(after).toHaveLength(4);
  expect(after[3]).toMatchObject({ id: added.id, reelId, ...text, version: 1, chosenClipId: null });
  await expect(addPart(db, userId, added, { ...text, words: "Other" })).rejects.toThrow(
    "already added",
  );
  expect(await listReels(db, userId)).toMatchObject([{ step: "film" }]);
});

test("an added part follows the rules for a part, and a reel can't grow forever", async () => {
  const { userId, read } = await start(db);
  const besides = (await read())[0]!.id;
  const add = (changed = {}) =>
    addPart(db, userId, { id: randomUUID(), besides }, { ...text, ...changed });
  await expect(add({ words: "", shot: "" })).rejects.toThrow("Write");
  await expect(add({ targetSeconds: 91 })).rejects.toThrow("1 to 90");
  for (let i = 3; i < 12; i++) await add();
  await expect(add()).rejects.toThrow("at most 12 parts");
  expect(await read()).toHaveLength(12);
});

test("undoing a rewrite brings back the text from before it, one rewrite at a time", async () => {
  const { userId, read } = await start(db);
  const [partId, untouched] = (await read()).map((part) => part.id) as [string, string];
  await savePart(db, userId, { partId, version: 1 }, text);
  expect(await rewrittenParts(db, userId, await read())).toEqual(new Set());
  await rewritePart(db, userId, { partId, version: 2 }, "warmer", fakeWriter);
  await rewritePart(db, userId, { partId, version: 3 }, "shorter", fakeWriter);
  expect(await rewrittenParts(db, userId, await read())).toEqual(new Set([partId]));

  const undo = async (id: string, version: number) => {
    const shown = (await read()).find((part) => part.id === id)!;
    return undoRewrite(db, userId, { partId: id, version }, shown);
  };
  await undo(partId, 4);
  expect((await read())[0]).toMatchObject({ words: "Rewritten: warmer", version: 5 });
  // A second tap from the same page doesn't go back further than the first did.
  await expect(undo(partId, 4)).rejects.toThrow("somewhere else");
  await undo(partId, 5);
  expect((await read())[0]).toMatchObject(text);
  expect(await rewrittenParts(db, userId, await read())).toEqual(new Set());
  await expect(undo(partId, 6)).rejects.toThrow("no rewrite");
  await expect(undo(untouched, 1)).rejects.toThrow("no rewrite");
});

test("a rewrite that was edited since can't be undone, so the edit isn't lost", async () => {
  const { userId, read } = await start(db);
  const partId = (await read())[0]!.id;
  await rewritePart(db, userId, { partId, version: 1 }, "warmer", fakeWriter);
  await savePart(db, userId, { partId, version: 2 }, text);
  expect(await rewrittenParts(db, userId, await read())).toEqual(new Set());
  await expect(undoRewrite(db, userId, { partId, version: 3 }, text)).rejects.toThrow("no rewrite");
  expect((await read())[0]).toMatchObject(text);
});

test("nobody can add to someone else's reel, or undo with someone else's rewrite", async () => {
  const [owner, stranger] = [await start(db), await start(db)];
  const [part] = await owner.read();
  const added = { id: randomUUID(), besides: part!.id };
  await expect(addPart(db, stranger.userId, added, text)).rejects.toThrow("no longer exists");
  await rewritePart(db, owner.userId, { partId: part!.id, version: 1 }, "warmer", fakeWriter);
  const shown = (await owner.read())[0]!;
  const undo = (userId: string, partId: string, version: number) =>
    undoRewrite(db, userId, { partId, version }, shown);
  await expect(undo(stranger.userId, part!.id, 2)).rejects.toThrow("no longer exists");

  const same = (await stranger.read())[0]!.id;
  const { words, shot, framing, targetSeconds } = (await owner.read())[0]!;
  await savePart(
    db,
    stranger.userId,
    { partId: same, version: 1 },
    { words, shot, framing, targetSeconds },
  );
  expect(await rewrittenParts(db, stranger.userId, await stranger.read())).toEqual(new Set());
  await expect(undo(stranger.userId, same, 2)).rejects.toThrow("no rewrite");
  expect(await owner.read()).toHaveLength(3);
});

test("undoing goes back to the newest text that was rewritten into this one", async () => {
  const { userId, read } = await start(db);
  const partId = (await read())[0]!.id;
  for (const [version, words] of [
    [1, "First"],
    [3, "Second"],
  ] as const) {
    await savePart(db, userId, { partId, version }, { ...text, words });
    await rewritePart(db, userId, { partId, version: version + 1 }, "warmer", fakeWriter);
  }
  const shown = (await read())[0]!;
  await undoRewrite(db, userId, { partId, version: 5 }, shown);
  expect((await read())[0]).toMatchObject({ words: "Second" });
});

test("undoing a rewrite is refused while there is typing it would throw away", async () => {
  const { userId, read } = await start(db);
  const partId = (await read())[0]!.id;
  await rewritePart(db, userId, { partId, version: 1 }, "warmer", fakeWriter);
  const rewritten = (await read())[0]!;
  const typed = { ...rewritten, shot: "Garden" };
  await expect(undoRewrite(db, userId, { partId, version: 2 }, typed)).rejects.toThrow(
    "Save what you typed",
  );
  expect((await read())[0]).toEqual(rewritten);
});
