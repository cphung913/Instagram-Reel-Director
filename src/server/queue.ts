import { PgBoss } from "pg-boss";
import { env } from "@/env";
import { logError } from "./log";

/** Carries the folder, so files can be cleaned up when the clip itself is already deleted. */
export type Job = { type: "clip"; clipId: string; folder: string };
export interface Queue {
  send(job: Job): Promise<void>;
}

export const QUEUE = "media";
export const JOB_MINUTES = 15;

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
