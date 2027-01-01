import { sql } from "drizzle-orm";
import { PgBoss } from "pg-boss";
import type { Db } from "@/db/client";
import { env } from "@/env";
import { logError } from "./log";

/** Carries the folder, so files can be cleaned up when the clip or reel is already deleted. */
export type Job =
  | { type: "clip"; clipId: string; folder: string }
  | { type: "export"; exportId: string; folder: string }
  | { type: "critique"; clipId: string };
export interface Queue {
  send(job: Job): Promise<void>;
}

export const QUEUE = "media";
/** Apart from the rest, because waiting for the AI must not hold up other takes and reels. */
export const CRITIQUES = "critiques";
/** What the worker's connections to the database are called, which shows that it is running. */
const WORKER = "reel-worker";
const JOB_MINUTES = 15;
/** A worker that dies again and again never reports back, so work can be stuck. */
export const STUCK_MINUTES = JOB_MINUTES * 4;
export const isStuck = (work: { status: string; updatedAt: Date }) =>
  work.status === "processing" && work.updatedAt.getTime() < Date.now() - STUCK_MINUTES * 60 * 1000;

/** Creates the queues if needed. Safe to call from the website and the worker. */
export async function startBoss(url: string, role: "sender" | "worker"): Promise<PgBoss> {
  const boss = new PgBoss({
    connectionString: url,
    max: 3,
    supervise: role === "worker",
    schedule: false,
    // Passed on to the connections. One has to stay open while long jobs leave nothing to ask.
    ...(role === "worker" && { application_name: WORKER, idleTimeoutMillis: 0 }),
  });
  boss.on("error", (error) => logError("Queue error", error));
  await boss.start();
  // Retries cover a worker that dies mid-job. Ordinary failures are recorded
  // on the clip, where the user gets a retry button.
  for (const name of [QUEUE, CRITIQUES])
    await boss.createQueue(name, {
      retryLimit: 2,
      expireInSeconds: JOB_MINUTES * 60,
      // A worker that vanishes is noticed after a minute instead of when the job expires.
      heartbeatSeconds: 60,
    });
  return boss;
}

export const queueWith = (boss: PgBoss): Queue => ({
  async send(job) {
    await boss.send(job.type === "critique" ? CRITIQUES : QUEUE, job);
  },
});

/** Whether a worker is connected to this database. Jobs wait in the queue until one is. */
export async function workerIsRunning(db: Db): Promise<boolean> {
  const found = await db.execute(
    sql`select 1 from pg_stat_activity
      where application_name = ${WORKER} and datname = current_database() limit 1`,
  );
  return found.rows.length > 0;
}

const store = globalThis as { __reelBoss?: Promise<PgBoss> };
export const queue: Queue = {
  async send(job) {
    store.__reelBoss ??= startBoss(env().DATABASE_URL, "sender");
    try {
      await queueWith(await store.__reelBoss).send(job);
    } catch (error) {
      store.__reelBoss = undefined;
      throw error;
    }
  },
};
