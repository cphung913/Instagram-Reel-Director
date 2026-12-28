import { writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, expect, test, vi } from "vitest";
import { connect } from "@/db/client";
import { clips } from "@/db/schema";
import {
  addClip,
  chooseClip,
  getClip,
  listClips,
  processClip,
  retryClip,
  scriptChanged,
} from "@/server/clips";
import { addTypedIdea } from "@/server/ideas";
import { deleteAccount } from "@/server/profiles";
import { createReel, deletePart, deleteReel, getReel, listReels, savePart } from "@/server/scripts";
import type { Storage } from "@/server/storage/types";
import { fakeWriter } from "@/server/writer/fake";
import { testDatabaseUrl } from "../support/database";
import { inspect, makeClip, read, recordingQueue, temporaryStorage } from "../support/media";
import { createUser } from "../support/users";

const { db, close } = connect(testDatabaseUrl);
afterAll(close);
beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));

const good = await makeClip();
const silent = await makeClip({ sound: null });

async function start() {
  const { id: userId } = await createUser(db);
  const reelId = await createReel(db, userId, await addTypedIdea(db, userId, "Hook"), fakeWriter);
  const storage = await temporaryStorage();
  const queue = recordingQueue();
  const parts = async () => (await getReel(db, userId, reelId))!.parts;
  const part = (await parts())[0]!;
  const add = (file = good, partId = part.id) =>
    addClip(db, { storage, queue }, userId, partId, read(file));
  const film = async (file = good, partId = part.id) => {
    const id = await add(file, partId);
    await process(id);
    return id;
  };
  const process = async (id: string, files: Storage = storage) =>
    processClip(db, files, { clipId: id, folder: (await clip(id)).folder });
  const clip = async (id: string) => (await getClip(db, userId, id))!;
  return { userId, reelId, storage, queue, parts, part, add, film, process, clip };
}

test("a good take is queued, converted, kept with its original and chosen", async () => {
  const { userId, storage, queue, parts, add, process, clip } = await start();
  const id = await add();
  expect(queue.jobs).toEqual([{ type: "clip", clipId: id, folder: (await clip(id)).folder }]);
  expect((await clip(id)).status).toBe("processing");

  await process(id);
  expect(await clip(id)).toMatchObject({ status: "ready", problems: [], seconds: 1 });
  expect((await parts())[0]!.chosenClipId).toBe(id);
  expect(await listReels(db, userId)).toMatchObject([{ step: "film" }]);

  const files = await storage.files();
  expect(files.map((file) => path.basename(file)).sort()).toEqual(["original", "video.mp4"]);
  const { video, audio } = await inspect(files.find((file) => file.endsWith(".mp4"))!);
  expect(video).toMatchObject({ width: 1080, height: 1920, avg_frame_rate: "30/1" });
  expect(audio).toMatchObject({ codec_name: "aac", sample_rate: "48000", channels: 2 });
});

test("the newest good take is used until the user picks one", async () => {
  const { userId, parts, film } = await start();
  const chosen = async () => (await parts())[0]!.chosenClipId;
  const first = await film();
  const bad = await film(silent);
  expect(await chosen()).toBe(first);
  const second = await film();
  expect(await chosen()).toBe(second);
  await chooseClip(db, userId, bad);
  expect(await chosen()).toBe(bad);
  await film();
  expect(await chosen()).toBe(bad);
});

test("a take without sound is fine for a part with no words", async () => {
  const { parts, film, clip } = await start();
  const [spoken, , wordless] = await parts();
  expect((await clip(await film(silent, spoken!.id))).problems).toMatchObject([{ kind: "sound" }]);
  expect((await clip(await film(silent, wordless!.id))).problems).toEqual([]);
});

test("changing the words is noticed and leaves the take in place", async () => {
  const { userId, parts, part, film, clip } = await start();
  const id = await film();
  expect(scriptChanged(await clip(id), (await parts())[0]!)).toBe(false);
  await savePart(db, userId, { partId: part.id, version: 1 }, { ...part, words: "Other words" });
  const [changed] = await parts();
  expect(scriptChanged(await clip(id), changed!)).toBe(true);
  expect(changed!.chosenClipId).toBe(id);
});

test("a file that isn't a video fails with a reason and can be tried again", async () => {
  const { userId, queue, add, process, clip } = await start();
  const notVideo = path.join(path.dirname(good), "note.mp4");
  await writeFile(notVideo, "not a video");
  const id = await add(notVideo);
  await process(id);
  expect(await clip(id)).toMatchObject({
    status: "failed",
    error: expect.stringContaining("couldn't be read"),
  });
  await expect(chooseClip(db, userId, id)).rejects.toThrow("isn't ready");
  await retryClip(db, queue, userId, id);
  await retryClip(db, queue, userId, id);
  expect(queue.jobs).toHaveLength(2);
  expect(await clip(id)).toMatchObject({ status: "processing", error: null });
});

test("a take stuck for an hour can be tried again", async () => {
  const { userId, queue, add } = await start();
  const id = await add();
  await db
    .update(clips)
    .set({ updatedAt: new Date(Date.now() - 61 * 60 * 1000) })
    .where(eq(clips.id, id));
  await retryClip(db, queue, userId, id);
  expect(queue.jobs).toHaveLength(2);
});

test("a take that can't be queued says so instead of waiting forever", async () => {
  const { userId, part, storage, clip } = await start();
  const queue = { send: () => Promise.reject(new Error("no connection")) };
  const id = await addClip(db, { storage, queue }, userId, part.id, read(good));
  expect((await clip(id)).status).toBe("failed");
});

test("an upload that breaks off leaves nothing behind", async () => {
  const { userId, part, storage, queue } = await start();
  const broken = Readable.from(
    (async function* () {
      yield Buffer.from("start");
      throw new Error("connection lost");
    })(),
  );
  await expect(addClip(db, { storage, queue }, userId, part.id, broken)).rejects.toThrow("lost");
  expect(await listClips(db, [part.id])).toEqual([]);
  expect(await storage.files()).toEqual([]);
});

test("nobody can add to, see or change someone else's takes", async () => {
  const { part, storage, queue, film } = await start();
  const id = await film();
  const { id: stranger } = await createUser(db);
  expect(await getClip(db, stranger, id)).toBeNull();
  await expect(chooseClip(db, stranger, id)).rejects.toThrow("isn't ready");
  await expect(retryClip(db, queue, stranger, id)).rejects.toThrow("no longer exists");
  await expect(addClip(db, { storage, queue }, stranger, part.id, read(good))).rejects.toThrow(
    "no longer exists",
  );
});

test("deleting a part needs the user to know about its takes, and removes their files", async () => {
  const { userId, storage, parts, part, film } = await start();
  await film();
  const other = (await parts())[1]!;
  await film(good, other.id);
  await expect(deletePart(db, storage, userId, part.id, 0)).rejects.toThrow("new take");
  await deletePart(db, storage, userId, part.id, 1);
  const files = await storage.files();
  expect(files).toHaveLength(2);
  expect(files.every((file) => file.includes(other.id))).toBe(true);
});

test("files that can't be deleted keep the reel, so deleting can be tried again", async () => {
  const { userId, reelId, storage, film } = await start();
  await film();
  const failing = { ...storage, deletePrefix: () => Promise.reject(new Error("bucket is down")) };
  await expect(deleteReel(db, failing, userId, reelId)).rejects.toThrow("bucket is down");
  expect(await getReel(db, userId, reelId)).not.toBeNull();
  await deleteReel(db, storage, userId, reelId);
  expect(await storage.files()).toEqual([]);
});

test("a take deleted while it is processed leaves no files", async () => {
  const { userId, reelId, storage, add, process } = await start();
  const id = await add();
  const slow = {
    ...storage,
    put: async (...args: Parameters<typeof storage.put>) => {
      await deleteReel(db, storage, userId, reelId);
      await storage.put(...args);
    },
  };
  await process(id, slow);
  expect(await storage.files()).toEqual([]);
});

test("deleting the account deletes every file", async () => {
  const { userId, storage, film } = await start();
  await film();
  await deleteAccount(db, storage, userId);
  expect(await storage.files()).toEqual([]);
});

test("files stored just before a crash go when the deleted take's job is tried again", async () => {
  const { userId, reelId, storage, add, clip } = await start();
  const id = await add();
  const { folder } = await clip(id);
  await deleteReel(db, storage, userId, reelId);
  await storage.put(`${folder}/video.mp4`, read(good), "video/mp4");
  await processClip(db, storage, { clipId: id, folder });
  expect(await storage.files()).toEqual([]);
});

test("an attempt that fails after another one worked changes nothing", async () => {
  const { storage, parts, add, process, clip } = await start();
  const id = await add();
  const overtaken = {
    ...storage,
    put: async () => {
      await process(id);
      throw new Error("connection lost");
    },
  };
  await process(id, overtaken);
  expect((await clip(id)).status).toBe("ready");
  expect((await parts())[0]!.chosenClipId).toBe(id);
  expect(await storage.files()).toHaveLength(2);
});

test("a reel's files go even when its ID is sent in capitals", async () => {
  const { userId, reelId, storage, film } = await start();
  await film();
  await deleteReel(db, storage, userId, reelId.toUpperCase());
  expect(await storage.files()).toEqual([]);
});
