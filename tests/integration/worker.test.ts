import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, expect, test, vi } from "vitest";
import { clips, parts as partsTable } from "@/db/schema";
import { listExports, startExport } from "@/server/exports";
import { addTypedIdea } from "@/server/ideas";
import { QUEUE, queueWith, startBoss, workerIsRunning } from "@/server/queue";
import { createReel, getReel } from "@/server/scripts";
import { folders } from "@/server/storage/keys";
import { separateDatabase } from "../support/database";
import { fakeWriter } from "../support/fake-writer";
import { makeClip, otherFfmpeg, read, temporaryStorage } from "../support/media";
import { createUser } from "../support/users";

// Starts the real worker as a process of its own, because what matters here is how it ends.

const { url, db, remove } = await separateDatabase("worker");
const website = await startBoss(url, "sender");
const queue = queueWith(website);
const storage = await temporaryStorage();
const good = await makeClip();
const workers = new Set<ChildProcess>();

afterEach(async () => {
  const ended = [...workers].map((worker) => once(worker, "exit"));
  for (const worker of workers) worker.kill("SIGKILL");
  await Promise.all(ended);
});
afterAll(async () => {
  await website.stop({ graceful: false });
  await remove();
});

/** ffmpeg that never finishes, and notes its process so that a test can look for it. */
async function endlessFfmpeg() {
  const note = path.join(await mkdtemp(path.join(tmpdir(), "reel-test-")), "pid");
  const PATH = await otherFfmpeg(`echo $$ > '${note}'; exec sleep 300`);
  const pid = async () => Number(await readFile(note, "utf8"));
  return {
    PATH,
    started: async () => {
      await vi.waitFor(async () => expect(await pid()).toBeGreaterThan(0), 10_000);
      return pid();
    },
    forget: () => rm(note, { force: true }),
  };
}

const alive = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

async function startWorker(settings: Record<string, string> = {}, preload: string[] = []) {
  const child = spawn(process.execPath, [...preload, "--import", "tsx", "src/worker.ts"], {
    env: {
      ...{ PATH: process.env.PATH, NODE_ENV: "test", DATABASE_URL: url, TMPDIR: temporary },
      ...{ STORAGE_DIR: storage.root, SPEECH_MODEL_DIR: "/nowhere", ...settings },
    },
    // A group of its own, which a terminal also gives each command.
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  workers.add(child);
  const ended = once(child, "exit").then(() => void workers.delete(child));
  let said = "";
  for (const stream of [child.stdout, child.stderr])
    stream.setEncoding("utf8").on("data", (text) => (said += text));
  const ready = () =>
    vi.waitFor(() => expect(said).toContain("Worker is ready"), { timeout: 10_000 });
  return {
    ready,
    ended,
    said: () => said,
    /** Ctrl-C reaches every program in the terminal's group, not only the worker. */
    async ctrlC() {
      process.kill(-child.pid!, "SIGINT");
      await ended;
    },
    async stop(signal: NodeJS.Signals) {
      child.kill(signal);
      await ended;
    },
  };
}
const temporary = await mkdtemp(path.join(tmpdir(), "reel-test-"));
/** tsx keeps its own cache there. */
const leftBehind = async () => (await readdir(temporary)).filter((name) => !name.startsWith("tsx"));

async function reel() {
  const { id: userId } = await createUser(db);
  const reelId = await createReel(db, userId, await addTypedIdea(db, userId, "Hook"), fakeWriter);
  const { parts } = (await getReel(db, userId, reelId))!;
  const take = async (part: (typeof parts)[number], status: "processing" | "ready") => {
    const id = randomUUID();
    const folder = `${folders.part(userId, reelId, part.id)}/${id}`;
    await storage.put(`${folder}/original/000`, read(good), "video/mp4");
    await storage.put(`${folder}/video.mp4`, read(good), "video/mp4");
    const { words, shot } = part;
    await db
      .insert(clips)
      .values({ id, partId: part.id, folder, pieces: 1, words, shot, status, seconds: 1 });
    return { id, folder };
  };
  return { userId, reelId, parts, take };
}

async function uploadedTake() {
  const { parts, take } = await reel();
  const { id, folder } = await take(parts[0]!, "processing");
  await queue.send({ type: "clip", clipId: id, folder });
  const clip = async () => (await db.query.clips.findFirst({ where: eq(clips.id, id) }))!;
  return { clip };
}

const becomes = (look: () => Promise<{ status: string }>, status: string) =>
  vi.waitFor(async () => expect((await look()).status).toBe(status), {
    timeout: 15_000,
    interval: 100,
  });

test("Ctrl-C leaves a take for the next worker, however often it happens", async () => {
  const { clip } = await uploadedTake();
  const ffmpeg = await endlessFfmpeg();
  // More often than the queue tries a job again after a crash.
  for (let i = 0; i < 4; i++) {
    await ffmpeg.forget();
    const worker = await startWorker({ PATH: ffmpeg.PATH });
    const pid = await ffmpeg.started();
    // Leads a group of its own, so Ctrl-C can't end it before the worker knows why.
    expect(alive(-pid)).toBe(true);
    await worker.ctrlC();
    expect(alive(pid)).toBe(false);
    expect(await leftBehind()).toEqual([]);
    expect(await clip()).toMatchObject({ status: "processing", error: null });
  }
  await startWorker();
  await becomes(clip, "ready");
}, 60_000);

test.each(["SIGTERM", "SIGHUP"] as const)(
  "%s leaves a finished reel for the next worker and no ffmpeg behind",
  async (signal) => {
    const { userId, reelId, parts, take } = await reel();
    for (const part of parts) {
      const { id } = await take(part, "ready");
      await db.update(partsTable).set({ chosenClipId: id }).where(eq(partsTable.id, part.id));
    }
    await startExport(db, queue, userId, reelId, { captions: false });
    const latest = async () => (await listExports(db, reelId))[0]!;

    const ffmpeg = await endlessFfmpeg();
    const worker = await startWorker({ PATH: ffmpeg.PATH });
    const pid = await ffmpeg.started();
    await worker.stop(signal);
    expect(alive(pid)).toBe(false);
    expect(await leftBehind()).toEqual([]);
    expect(await latest()).toMatchObject({ status: "processing", error: null });
    await startWorker();
    await becomes(latest, "ready");
  },
  40_000,
);

test("a take whose worker crashed is finished by the next one, which clears up after it", async () => {
  const { clip } = await uploadedTake();
  const ffmpeg = await endlessFfmpeg();
  const crashing = await startWorker({ PATH: ffmpeg.PATH });
  const pid = await ffmpeg.started();
  await crashing.stop("SIGKILL");
  // Nothing could stop it, and here it would go on for minutes.
  process.kill(pid, "SIGKILL");
  expect(await leftBehind()).toHaveLength(1);
  expect((await clip()).status).toBe("processing");

  // The queue only notices after a minute without a sign of life.
  await db.execute(
    sql`update pgboss.job set heartbeat_on = now() - interval '2 minutes' where state = 'active'`,
  );
  await website.supervise(QUEUE);
  await (await startWorker()).ready();
  await becomes(clip, "ready");
  await vi.waitFor(async () => expect(await leftBehind()).toEqual([]));
}, 40_000);

test("takes are prepared while the AI is still watching another one", async () => {
  const silent = "data:text/javascript,globalThis.fetch=()=>new Promise(()=>{})";
  const worker = await startWorker({ GEMINI_API_KEY: "test" }, ["--import", silent]);
  const first = await uploadedTake();
  await becomes(first.clip, "ready");
  const second = await uploadedTake();
  await becomes(second.clip, "ready");
  expect((await first.clip()).critiqueStatus).toBe("processing");

  await worker.ctrlC();
  expect((await first.clip()).critiqueStatus).toBe("processing");
  expect(await leftBehind()).toEqual([]);
  await startWorker();
  // Without a key it says so, which shows that the job came back.
  await vi.waitFor(
    async () => expect((await first.clip()).critiqueError).toContain("GEMINI_API_KEY"),
    10_000,
  );
}, 40_000);

test("the website can tell whether a worker is running", async () => {
  // Postgres takes a moment to notice that the last test's worker is gone.
  await vi.waitFor(async () => expect(await workerIsRunning(db)).toBe(false));
  const worker = await startWorker();
  await worker.ready();
  expect(await workerIsRunning(db)).toBe(true);
  await worker.stop("SIGKILL");
  await vi.waitFor(async () => expect(await workerIsRunning(db)).toBe(false));
}, 20_000);

test("the worker says what is wrong with ffmpeg when it starts", async () => {
  const limited = await startWorker({
    PATH: await otherFfmpeg("", '"$REAL" "$@" | grep -v -e zscale -e " ass "; exit'),
  });
  await limited.ready();
  expect(limited.said()).toMatch(/can't convert HDR.*ffmpeg-full/);
  expect(limited.said()).toMatch(/can't draw captions.*ffmpeg-full/);
  expect(limited.said()).toContain("Run pnpm speech-model");

  const missing = await startWorker({ PATH: "/nowhere" });
  await missing.ended;
  expect(missing.said()).toContain("ffmpeg isn't installed");
  expect(missing.said()).not.toContain("Worker is ready");
}, 20_000);
