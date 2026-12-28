import { PgBoss } from "pg-boss";
import { env } from "@/env";
import { logError } from "./log";

/** Carries the folder, so files can be cleaned up when the clip or reel is already deleted. */
export type Job =
  | { type: "clip"; clipId: string; folder: string }
  | { type: "export"; exportId: string; folder: string };
export interface Queue {
  send(job: Job): Promise<void>;
}

export const QUEUE = "media";
const JOB_MINUTES = 15;
/** A worker that dies again and again never reports back, so work can be stuck. */
export const STUCK_MINUTES = JOB_MINUTES * 4;
export const isStuck = (work: { status: string; updatedAt: Date }) =>
  work.status === "processing" && work.updatedAt.getTime() < Date.now() - STUCK_MINUTES * 60 * 1000;

/** Creates the queue if needed. Safe to call from the website and the worker. */
export async function startBoss(url: string, role: "sender" | "worker"): Promise<PgBoss> {
  const boss = new PgBoss({
    connectionString: url,
    max: 3,
    supervise: role === "worker",
    schedule: false,
  });
  boss.on("error", (error) => logError("Queue error", error));
  await boss.start();
  // Retries cover a worker that dies mid-job. Ordinary failures are recorded
  // on the clip, where the user gets a retry button.
  await boss.createQueue(QUEUE, {
    retryLimit: 2,
    expireInSeconds: JOB_MINUTES * 60,
    // A worker that vanishes is noticed after a minute instead of when the job expires.
    heartbeatSeconds: 60,
  });
  return boss;
}

const store = globalThis as { __reelBoss?: Promise<PgBoss> };
export const queue: Queue = {
  async send(job) {
    store.__reelBoss ??= startBoss(env().DATABASE_URL, "sender");
    try {
      await (await store.__reelBoss).send(QUEUE, job);
    } catch (error) {
      store.__reelBoss = undefined;
      throw error;
    }
  },
};
