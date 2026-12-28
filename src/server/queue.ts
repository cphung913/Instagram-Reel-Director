import { PgBoss } from "pg-boss";
import { env } from "@/env";

export type Job = { type: "clip"; clipId: string };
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
  boss.on("error", (error) => console.error("queue error", error));
  await boss.start();
  // Retries cover a worker that dies mid-job. Ordinary failures are recorded
  // on the clip, where the user gets a retry button.
  await boss.createQueue(QUEUE, { retryLimit: 2, expireInSeconds: JOB_MINUTES * 60 });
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
