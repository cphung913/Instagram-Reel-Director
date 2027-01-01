import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, expect, test, vi } from "vitest";
import { MAX_CLIP_BYTES, PIECE_BYTES, pieceSizes } from "@/clip-size";
import { connect } from "@/db/client";
import { clips } from "@/db/schema";
import {
  addPiece,
  askForCritique,
  beingWatched,
  canAskForCritique,
  chooseClip,
  deleteClip,
  finishUpload,
  getClip,
  listClips,
  processClip,
  processCritique,
  retryClip,
  scriptChanged,
} from "@/server/clips";
import { addTypedIdea } from "@/server/ideas";
import { deleteAccount } from "@/server/profiles";
import {
  createReel,
  deletePart,
  deleteReel,
  getReel,
  listReels,
  movePart,
  savePart,
} from "@/server/scripts";
import type { Critic, TakeToWatch } from "@/server/critic/types";
import { UserError } from "@/server/errors";
import type { Storage } from "@/server/storage/types";
import { testDatabaseUrl } from "../support/database";
import { critique, fakeCritic } from "../support/fake-critic";
import { fakeWriter } from "../support/fake-writer";
import { inspect, makeClip, read, recordingQueue, temporaryStorage } from "../support/media";
import { createUser } from "../support/users";

const { db, close } = connect(testDatabaseUrl);
afterAll(close);
beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));

const good = await makeClip();
const silent = await makeClip({ sound: null });

type Services = Parameters<typeof finishUpload>[1];

/** What the page does with a chosen file. */
async function upload(services: Services, userId: string, partId: string, file: string) {
  const clipId = randomUUID();
  const content = await readFile(file);
  for (const [i, size] of pieceSizes(content.length).entries()) {
    const piece = content.subarray(i * PIECE_BYTES, i * PIECE_BYTES + size);
    const body = Readable.from([piece]);
    await addPiece(db, services.storage, userId, { partId, clipId }, i, body);
  }
  await finishUpload(db, services, userId, { partId, clipId, bytes: content.length });
  return clipId;
}

async function start() {
  const { id: userId } = await createUser(db);
  const reelId = await createReel(db, userId, await addTypedIdea(db, userId, "Hook"), fakeWriter);
  const storage = await temporaryStorage();
  const queue = recordingQueue();
  const parts = async () => (await getReel(db, userId, reelId))!.parts;
  const part = (await parts())[0]!;
  const add = (file = good, partId = part.id) => upload({ storage, queue }, userId, partId, file);
  const film = async (file = good, partId = part.id) => {
    const id = await add(file, partId);
    await process(id);
    return id;
  };
  /** What the worker does with a take, one job after the other. */
  const process = async (id: string, files: Storage = storage, critic: Critic = fakeCritic) => {
    const next = recordingQueue();
    const job = { clipId: id, folder: (await clip(id)).folder };
    await processClip(db, { storage: files, queue: next }, job);
    for (const job of next.jobs)
      if (job.type === "critique") await processCritique(db, { storage: files, critic }, job);
  };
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
  expect(files.map((file) => path.basename(file)).sort()).toEqual(["000", "video.mp4"]);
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
  const id = await upload({ storage, queue }, userId, part.id, good);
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
  const piece = { partId: part.id, clipId: randomUUID() };
  await expect(addPiece(db, storage, userId, piece, 0, broken)).rejects.toThrow("lost");
  await expect(
    finishUpload(db, { storage, queue }, userId, { ...piece, bytes: 5 }),
  ).rejects.toThrow("didn't arrive");
  expect(await listClips(db, [part.id])).toEqual([]);
  expect(await storage.files()).toEqual([]);
});

test("nobody can add to, see or change someone else's takes", async () => {
  const { part, storage, queue, film } = await start();
  const id = await film();
  const { id: stranger } = await createUser(db);
  expect(await getClip(db, stranger, id)).toBeNull();
  await expect(chooseClip(db, stranger, id)).rejects.toThrow("no longer exists");
  await expect(retryClip(db, queue, stranger, id)).rejects.toThrow("no longer exists");
  const services = { storage, queue };
  await expect(upload(services, stranger, part.id, good)).rejects.toThrow("no longer exists");
  await expect(
    finishUpload(db, services, stranger, { partId: part.id, clipId: randomUUID(), bytes: 1 }),
  ).rejects.toThrow("no longer exists");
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

test("deleting a take removes only its files, and the newest good take replaces it", async () => {
  const { userId, storage, parts, film } = await start();
  const chosen = async () => (await parts())[0]!;
  const first = await film();
  const second = await film();
  const bad = await film(silent);
  await chooseClip(db, userId, bad);

  // An ID means the same in capitals.
  await deleteClip(db, storage, userId, bad.toUpperCase());
  expect(await getClip(db, userId, bad)).toBeNull();
  expect((await storage.files()).some((file) => file.includes(bad))).toBe(false);
  expect(await storage.files()).toHaveLength(4);
  expect(await chosen()).toMatchObject({ chosenClipId: second, chosenByUser: false });
  // Deleting it again, say after a double tap, is harmless.
  await deleteClip(db, storage, userId, bad);

  await deleteClip(db, storage, userId, second);
  expect((await chosen()).chosenClipId).toBe(first);
  await deleteClip(db, storage, userId, first);
  expect((await chosen()).chosenClipId).toBeNull();
  expect(await storage.files()).toEqual([]);
});

test("deleting another take leaves the user's choice alone", async () => {
  const { userId, storage, parts, film } = await start();
  const first = await film();
  const second = await film();
  await chooseClip(db, userId, first);
  await deleteClip(db, storage, userId, second);
  expect((await parts())[0]).toMatchObject({ chosenClipId: first, chosenByUser: true });
});

test("nobody can delete someone else's take", async () => {
  const { userId, storage, film } = await start();
  const id = await film();
  const { id: stranger } = await createUser(db);
  await deleteClip(db, storage, stranger, id);
  expect(await getClip(db, userId, id)).not.toBeNull();
  expect(await storage.files()).toHaveLength(2);
});

test("a take whose files can't be deleted stays, so deleting can be tried again", async () => {
  const { userId, storage, parts, film } = await start();
  const id = await film();
  const failing = { ...storage, deletePrefix: () => Promise.reject(new Error("bucket is down")) };
  await expect(deleteClip(db, failing, userId, id)).rejects.toThrow("bucket is down");
  expect((await parts())[0]!.chosenClipId).toBe(id);
});

test("a take deleted on its own while it is processed leaves no files and isn't used", async () => {
  const { userId, storage, parts, add, process } = await start();
  const id = await add();
  const slow = {
    ...storage,
    put: async (...args: Parameters<typeof storage.put>) => {
      await deleteClip(db, storage, userId, id);
      await storage.put(...args);
    },
  };
  await process(id, slow);
  expect(await storage.files()).toEqual([]);
  expect((await parts())[0]!.chosenClipId).toBeNull();
});

test("choosing a take while it is being deleted says that it's gone", async () => {
  const { userId, storage, parts, film } = await start();
  const id = await film();
  let choosing: Promise<unknown> = Promise.resolve("not started");
  const deleting = {
    ...storage,
    deletePrefix: async (prefix: string) => {
      choosing = chooseClip(db, userId, id).catch((error) => error);
      await new Promise((resolve) => setTimeout(resolve, 100));
      await storage.deletePrefix(prefix);
    },
  };
  await deleteClip(db, deleting, userId, id);
  expect(String(await choosing)).toContain("no longer exists");
  expect((await parts())[0]!.chosenClipId).toBeNull();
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
  await processClip(db, { storage, queue: recordingQueue() }, { clipId: id, folder });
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

test("a clip larger than one piece is put back together", async () => {
  const { storage, add, process, clip } = await start();
  // An MP4 may carry filler, which makes this one as large as three pieces.
  const filler = Buffer.alloc(PIECE_BYTES * 2);
  filler.writeUInt32BE(filler.length);
  filler.write("free", 4);
  const large = path.join(path.dirname(good), "large.mp4");
  const content = Buffer.concat([await readFile(good), filler]);
  await writeFile(large, content);
  const id = await add(large);
  const stored = (await storage.files()).sort();
  expect(stored.map((file) => path.basename(file))).toEqual(["000", "001", "002"]);
  expect(content.equals(Buffer.concat(await Promise.all(stored.map((f) => readFile(f)))))).toBe(
    true,
  );
  await process(id);
  expect(await clip(id)).toMatchObject({ status: "ready", seconds: 1 });
});

test("finishing twice makes one take, which can't be changed afterwards", async () => {
  const { userId, part, storage, queue, add } = await start();
  const clipId = await add();
  const take = { partId: part.id, clipId };
  await finishUpload(db, { storage, queue }, userId, { ...take, bytes: 1 });
  expect(queue.jobs).toHaveLength(1);
  expect(await listClips(db, [part.id])).toHaveLength(1);
  await expect(addPiece(db, storage, userId, take, 0, read(silent))).rejects.toThrow("already");
});

test("pieces past the size limit are refused", async () => {
  const { userId, part, storage, queue } = await start();
  const take = { partId: part.id, clipId: randomUUID() };
  const last = pieceSizes(MAX_CLIP_BYTES).length;
  for (const piece of [last, -1, 0.5, NaN])
    await expect(addPiece(db, storage, userId, take, piece, read(good))).rejects.toThrow(
      "isn't expected",
    );
  await expect(
    finishUpload(db, { storage, queue }, userId, { ...take, bytes: MAX_CLIP_BYTES + 1 }),
  ).rejects.toThrow("over 500 MB");
  expect(await storage.files()).toEqual([]);
});

test("a part deleted during an upload leaves no files", async () => {
  const { userId, reelId, part, storage } = await start();
  const slow = {
    ...storage,
    put: async (...args: Parameters<typeof storage.put>) => {
      await deleteReel(db, storage, userId, reelId);
      await storage.put(...args);
    },
  };
  const take = { partId: part.id, clipId: randomUUID() };
  await expect(addPiece(db, slow, userId, take, 0, read(good))).rejects.toThrow("no longer exists");
  expect(await storage.files()).toEqual([]);
});

test.each(["part", "reel", "account"])(
  "a piece that arrives while the %s is being deleted doesn't stay",
  async (what) => {
    const { userId, reelId, part, storage } = await start();
    let adding: Promise<unknown> = Promise.resolve("not started");
    const deleting = {
      ...storage,
      deletePrefix: async (prefix: string) => {
        await storage.deletePrefix(prefix);
        const take = { partId: part.id, clipId: randomUUID() };
        adding = addPiece(db, storage, userId, take, 0, read(good)).catch((error) => error);
        await vi.waitFor(async () => expect(await storage.files()).toHaveLength(1));
        await new Promise((resolve) => setTimeout(resolve, 100));
      },
    };
    if (what === "part") await deletePart(db, deleting, userId, part.id, 0);
    if (what === "reel") await deleteReel(db, deleting, userId, reelId);
    if (what === "account") await deleteAccount(db, deleting, userId);
    expect(String(await adding)).toContain("no longer exists");
    expect(await storage.files()).toEqual([]);
  },
);

test("a take can be used while it is being watched, and then gets its critique", async () => {
  const { parts, part, storage, add, process, clip } = await start();
  const id = await add();
  const watched: TakeToWatch[] = [];
  await process(id, storage, {
    async watch(take) {
      watched.push(take);
      expect((await inspect(take.file)).video).toMatchObject({ width: 1080, height: 1920 });
      expect(await clip(id)).toMatchObject({ status: "ready", critiqueStatus: "processing" });
      expect((await parts())[0]!.chosenClipId).toBe(id);
      return critique;
    },
  });
  const { words, shot, framing, targetSeconds } = part;
  expect(watched).toMatchObject([
    { words, shot, framing, targetSeconds, seconds: 1, opensReel: true },
  ]);
  expect(await clip(id)).toMatchObject({ critiqueStatus: "ready", critique });
  expect((await parts())[0]!.chosenClipId).toBe(id);
});

test("a critique that fails says why, leaves the take usable and can be asked for again", async () => {
  const { userId, parts, storage, queue, add, process, clip } = await start();
  const id = await add();
  await process(id, storage, { watch: () => Promise.reject(new UserError("Limit reached.")) });
  expect(await clip(id)).toMatchObject({
    status: "ready",
    critiqueStatus: "failed",
    critiqueError: "Limit reached.",
    critique: null,
  });
  expect((await parts())[0]!.chosenClipId).toBe(id);

  await askForCritique(db, queue, userId, id);
  await askForCritique(db, queue, userId, id);
  expect(queue.jobs).toHaveLength(2);
  await process(id);
  expect(await clip(id)).toMatchObject({ critiqueStatus: "ready", critique, critiqueError: null });
  await askForCritique(db, queue, userId, id);
  expect(queue.jobs).toHaveLength(2);
});

test("a critique is a job of its own, so it can't hold up the next take", async () => {
  const { userId, storage, queue, add, clip } = await start();
  const id = await add();
  const { folder } = await clip(id);
  await processClip(db, { storage, queue }, { clipId: id, folder });
  expect(await clip(id)).toMatchObject({ status: "ready", critiqueStatus: "processing" });
  expect(queue.jobs.at(-1)).toEqual({ type: "critique", clipId: id });

  await db.update(clips).set({ critiqueStatus: "failed" }).where(eq(clips.id, id));
  await askForCritique(db, queue, userId, id);
  expect(queue.jobs.slice(1)).toEqual(Array(2).fill({ type: "critique", clipId: id }));
});

test("a worker that died before it asked for the critique asks when it has the job again", async () => {
  const { storage, queue, film, clip } = await start();
  const id = await film();
  await db.update(clips).set({ critiqueStatus: "processing" }).where(eq(clips.id, id));
  await processClip(db, { storage, queue }, { clipId: id, folder: (await clip(id)).folder });
  expect(queue.jobs.at(-1)).toEqual({ type: "critique", clipId: id });
});

test("a prepared take whose critique can't be queued is usable and says so", async () => {
  const { storage, add, clip } = await start();
  const id = await add();
  const broken = { send: () => Promise.reject(new Error("no connection")) };
  await processClip(
    db,
    { storage, queue: broken },
    { clipId: id, folder: (await clip(id)).folder },
  );
  expect(await clip(id)).toMatchObject({ status: "ready", critiqueStatus: "failed" });
});

test("a take from before the AI could watch is only watched when asked", async () => {
  const { userId, storage, queue, film, process, clip } = await start();
  const critic = { watch: vi.fn(fakeCritic.watch) };
  const id = await film();
  await db.update(clips).set({ critiqueStatus: null, critique: null }).where(eq(clips.id, id));
  await process(id, storage, critic);
  expect(critic.watch).not.toHaveBeenCalled();
  await askForCritique(db, queue, userId, id);
  await process(id, storage, critic);
  expect((await clip(id)).critique).toEqual(critique);
  // The queue may give the same job out again.
  await process(id, storage, critic);
  expect(critic.watch).toHaveBeenCalledTimes(1);
});

test("a critique that can't be queued says so instead of waiting forever", async () => {
  const { userId, film, clip } = await start();
  const id = await film();
  await db.update(clips).set({ critiqueStatus: "failed" }).where(eq(clips.id, id));
  const broken = { send: () => Promise.reject(new Error("no connection")) };
  await askForCritique(db, broken, userId, id);
  expect((await clip(id)).critiqueStatus).toBe("failed");
});

test("nobody can have someone else's take watched", async () => {
  const { queue, film } = await start();
  const id = await film();
  const { id: stranger } = await createUser(db);
  await expect(askForCritique(db, queue, stranger, id)).rejects.toThrow("no longer exists");
  expect(queue.jobs).toHaveLength(1);
});

test("a critique stuck for an hour can be asked for again, but not one for an unprepared take", async () => {
  const { userId, queue, add, clip } = await start();
  const id = await add();
  await askForCritique(db, queue, userId, id);
  expect((await clip(id)).critiqueStatus).toBeNull();

  const watching = { status: "ready", critiqueStatus: "processing" } as const;
  await db.update(clips).set(watching).where(eq(clips.id, id));
  await askForCritique(db, queue, userId, id);
  expect(queue.jobs).toHaveLength(1);
  await db
    .update(clips)
    .set({ updatedAt: new Date(Date.now() - 61 * 60 * 1000) })
    .where(eq(clips.id, id));
  await askForCritique(db, queue, userId, id);
  expect(queue.jobs).toHaveLength(2);

  await db
    .update(clips)
    .set({ critiqueStatus: "ready", updatedAt: new Date(Date.now() - 61 * 60 * 1000) })
    .where(eq(clips.id, id));
  await askForCritique(db, queue, userId, id);
  expect(queue.jobs).toHaveLength(2);
});

test("the page offers another critique once one has stalled, not while it is under way", async () => {
  const { film, clip } = await start();
  const take = await clip(await film());
  const fresh = { ...take, critiqueStatus: "processing" as const, updatedAt: new Date() };
  const stalled = { ...fresh, updatedAt: new Date(Date.now() - 61 * 60 * 1000) };
  expect([beingWatched(fresh), canAskForCritique(fresh)]).toEqual([true, false]);
  expect([beingWatched(stalled), canAskForCritique(stalled)]).toEqual([false, true]);
  expect([beingWatched(take), canAskForCritique(take)]).toEqual([false, false]);
});

test("a second worker that prepares the same take leaves its critique alone", async () => {
  const { storage, add, process, clip } = await start();
  const id = await add();
  const watch = vi.fn(fakeCritic.watch);
  let overtaken = false;
  const slow = {
    ...storage,
    put: async (...args: Parameters<typeof storage.put>) => {
      if (!overtaken) {
        overtaken = true;
        await process(id, storage, { watch });
      }
      await storage.put(...args);
    },
  };
  await process(id, slow, { watch });
  expect(watch).toHaveBeenCalledTimes(1);
  expect((await clip(id)).critiqueStatus).toBe("ready");
});

test("the hook is judged on the part that comes first now", async () => {
  const { userId, storage, parts, part, add, process } = await start();
  const opens = async (partId: string) => {
    const watch = vi.fn(fakeCritic.watch);
    await process(await add(good, partId), storage, { watch });
    return watch.mock.calls[0]![0].opensReel;
  };
  const [, second, third] = await parts();
  expect(await opens(second!.id)).toBe(false);
  await deletePart(db, storage, userId, part.id, 0);
  expect(await opens(second!.id)).toBe(true);
  expect(await opens(third!.id)).toBe(false);
  await movePart(db, userId, third!.id, -1);
  expect(await opens(third!.id)).toBe(true);
});
