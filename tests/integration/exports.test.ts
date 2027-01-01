import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, expect, test, vi } from "vitest";
import { connect } from "@/db/client";
import { clips, parts as partsTable, reelExports } from "@/db/schema";
import { convert } from "@/media/convert";
import type { Hear } from "@/media/hear";
import { measure } from "@/media/measure";
import {
  exportKey,
  fileName,
  getExport,
  listExports,
  processExport,
  startExport,
} from "@/server/exports";
import { addTypedIdea } from "@/server/ideas";
import { createReel, deleteReel, getReel, listReels, movePart } from "@/server/scripts";
import { folders } from "@/server/storage/keys";
import { testDatabaseUrl } from "../support/database";
import { fakeWriter } from "../support/fake-writer";
import { inspect, makeClip, read, recordingQueue, temporaryStorage } from "../support/media";
import { createUser } from "../support/users";

const { db, close } = connect(testDatabaseUrl);
afterAll(close);
beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));

const original = await makeClip({ seconds: 0.5 });
const converted = `${original}.converted.mp4`;
await convert(original, converted, await measure(original));

/** Hears one word in every take. */
const hear: Hear = async () => [{ text: "Hook", start: 0, end: 0.4 }];

/** A reel whose parts all have a take, except when `takes` is smaller. */
async function start(takes = 3, seconds = 0.5) {
  const { id: userId } = await createUser(db);
  const reelId = await createReel(db, userId, await addTypedIdea(db, userId, "Hook"), fakeWriter);
  const storage = await temporaryStorage();
  const queue = recordingQueue();
  const parts = async () => (await getReel(db, userId, reelId))!.parts;
  for (const { id: partId, words, shot } of (await parts()).slice(0, takes)) {
    const id = randomUUID();
    const folder = `${folders.part(userId, reelId, partId)}/${id}`;
    await storage.put(`${folder}/video.mp4`, read(converted), "video/mp4");
    const take = { id, partId, folder, pieces: 1, words, shot, seconds };
    await db.insert(clips).values({ ...take, status: "ready" });
    await db.update(partsTable).set({ chosenClipId: id }).where(eq(partsTable.id, partId));
  }
  const begin = (captions = false) => startExport(db, queue, userId, reelId, { captions });
  const process = async (files = storage) => {
    const job = queue.jobs.at(-1)!;
    if (job.type === "export") await processExport(db, { storage: files, hear }, job);
  };
  const latest = async () => (await listExports(db, reelId))[0]!;
  const finished = async () => (await storage.files()).filter((file) => file.includes("finished"));
  return { userId, reelId, storage, queue, parts, begin, process, latest, finished };
}

test("a reel with every take is built once and counts as finished", async () => {
  const { userId, queue, parts, begin, process, latest, finished } = await start();
  expect(await listReels(db, userId)).toMatchObject([{ step: "finish", finished: false }]);
  await Promise.all([begin(), begin()]);
  expect(queue.jobs).toHaveLength(1);
  await process();
  await begin();
  expect(queue.jobs).toHaveLength(1);
  expect(await latest()).toMatchObject({
    status: "ready",
    clipIds: (await parts()).map((part) => part.chosenClipId),
  });
  const [file] = await finished();
  expect((await inspect(file!)).seconds).toBeCloseTo(1.5, 1);
  expect(await listReels(db, userId)).toMatchObject([{ step: "finish", finished: true }]);
});

test("the same takes are built again only to add or remove captions", async () => {
  const { queue, begin, process, latest, finished } = await start();
  const videos = [];
  for (const captions of [true, true, false, false, true]) {
    const before = queue.jobs.length;
    await begin(captions);
    if (queue.jobs.length === before) continue;
    await process();
    expect(await latest()).toMatchObject({ status: "ready", captions });
    videos.push(await readFile((await finished())[0]!));
  }
  expect(videos).toHaveLength(3);
  expect(videos[1]!.equals(videos[0]!)).toBe(false);
});

test("changing the order makes it unfinished, and building again replaces the old video", async () => {
  const { userId, storage, parts, begin, process, latest, finished } = await start();
  await begin();
  await process();
  const first = await latest();
  await movePart(db, userId, (await parts())[0]!.id, 1);
  expect(await listReels(db, userId)).toMatchObject([{ finished: false }]);
  await begin();
  await process();
  expect(await listExports(db, first.reelId)).toHaveLength(1);
  expect(await finished()).toHaveLength(1);
  expect(await storage.size(exportKey(first))).toBeNull();
});

test("the old video stays when the new one can't replace it", async () => {
  const { userId, storage, parts, begin, process, latest } = await start();
  await begin();
  await process();
  const first = await latest();
  await movePart(db, userId, (await parts())[0]!.id, 1);
  await begin();
  const { id } = await latest();
  await process({
    ...storage,
    put: async (...args) => {
      await storage.put(...args);
      // Another attempt at the same build has failed meanwhile.
      await db.update(reelExports).set({ status: "failed" }).where(eq(reelExports.id, id));
    },
  });
  expect(await storage.size(exportKey(first))).toBeGreaterThan(0);
  expect(await listExports(db, first.reelId)).toMatchObject([
    { status: "failed" },
    { id: first.id, status: "ready" },
  ]);
});

test("an old video whose files couldn't be deleted goes with the next build", async () => {
  const { userId, storage, parts, begin, process, latest, finished } = await start();
  const offline = { ...storage, deletePrefix: () => Promise.reject(new Error("bucket is down")) };
  for (const files of [storage, offline, storage]) {
    await begin();
    await process(files);
    expect((await latest()).status).toBe("ready");
    await movePart(db, userId, (await parts())[0]!.id, 1);
  }
  expect(await finished()).toHaveLength(1);
});

test("the list says how far each reel is", async () => {
  const halfway = await start(2);
  const inList = async (userId: string) => (await listReels(db, userId))[0];
  expect(await inList(halfway.userId)).toMatchObject({ filmed: 2, partCount: 3, build: null });

  const { userId, storage, parts, begin, process, latest } = await start();
  expect(await inList(userId)).toMatchObject({ filmed: 3, partCount: 3, build: null });
  await begin();
  expect(await inList(userId)).toMatchObject({ build: "processing" });
  await process({ ...storage, put: () => Promise.reject(new Error("bucket is down")) });
  expect(await inList(userId)).toMatchObject({ build: "failed" });
  await begin();
  await process();
  expect(await inList(userId)).toMatchObject({ build: "ready", finished: true });

  // A newer build counts, not the video that is still there from before.
  await movePart(db, userId, (await parts())[0]!.id, 1);
  await begin();
  expect(await inList(userId)).toMatchObject({ build: "processing", finished: false });
  const old = new Date(Date.now() - 61 * 60 * 1000);
  const { id } = await latest();
  await db.update(reelExports).set({ updatedAt: old }).where(eq(reelExports.id, id));
  expect(await inList(userId)).toMatchObject({ build: "failed" });
});

test("a part without a take, or takes that are far too long, can't be built", async () => {
  await expect((await start(2)).begin()).rejects.toThrow("Every part needs a take");
  await expect((await start(3, 101)).begin()).rejects.toThrow("over 5 minutes");
});

test("a build that fails says so and can be tried again", async () => {
  const { storage, queue, begin, process, latest } = await start();
  await begin();
  await process({ ...storage, put: () => Promise.reject(new Error("bucket is down")) });
  expect(await latest()).toMatchObject({ status: "failed", error: expect.stringMatching(/again/) });
  await begin();
  expect(queue.jobs).toHaveLength(2);
  await process();
  expect((await latest()).status).toBe("ready");
});

test("a build that can't be queued fails, and one stuck for an hour can be started again", async () => {
  const { userId, reelId, queue, begin, latest } = await start();
  const broken = { send: () => Promise.reject(new Error("no connection")) };
  await startExport(db, broken, userId, reelId, { captions: false });
  expect((await latest()).status).toBe("failed");
  await begin();
  const old = new Date(Date.now() - 61 * 60 * 1000);
  await db
    .update(reelExports)
    .set({ updatedAt: old })
    .where(eq(reelExports.id, (await latest()).id));
  await begin();
  expect(queue.jobs).toHaveLength(2);
});

test("a take deleted before the build is reported", async () => {
  const { parts, begin, process, latest } = await start();
  await begin();
  await db.delete(clips).where(eq(clips.id, (await parts())[0]!.chosenClipId!));
  await process();
  expect((await latest()).error).toContain("was deleted");
});

test("a reel deleted during or before the build leaves no files", async () => {
  for (const during of [true, false]) {
    const { userId, reelId, storage, begin, process } = await start();
    await begin();
    if (!during) await deleteReel(db, storage, userId, reelId);
    await process({
      ...storage,
      put: async (...args) => {
        await deleteReel(db, storage, userId, reelId);
        await storage.put(...args);
      },
    });
    expect(await storage.files()).toEqual([]);
  }
});

test("nobody can build or fetch someone else's reel", async () => {
  const { userId, reelId, queue, begin, latest } = await start();
  await begin();
  const { id } = await latest();
  const { id: stranger } = await createUser(db);
  expect(await getExport(db, stranger, id)).toBeNull();
  expect((await getExport(db, userId, id))!.title).toBe("Hook");
  await expect(startExport(db, queue, stranger, reelId, { captions: false })).rejects.toThrow(
    "no longer exists",
  );
});

test.each([
  ['Why I "stopped"\r\n using timers', "why-i-stopped-using-timers.mp4"],
  ["Café für alle", "cafe-fur-alle.mp4"],
  ["日本", "reel.mp4"],
])("the download of %j has a safe name", (title, name) => {
  expect(fileName(title)).toBe(name);
});
