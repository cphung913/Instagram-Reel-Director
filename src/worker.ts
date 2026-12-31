import { connect } from "@/db/client";
import { parseWorkerEnv } from "@/env";
import { processClip } from "@/server/clips";
import { openCritic } from "@/server/critic";
import { processExport } from "@/server/exports";
import { QUEUE, startBoss, type Job } from "@/server/queue";
import { openStorage } from "@/server/storage";

// Runs next to the website and does the slow video work, one job at a time.
const settings = parseWorkerEnv(process.env);
const { db } = connect(settings.DATABASE_URL);
const storage = openStorage(settings);
const critic = openCritic(settings);
const boss = await startBoss(settings.DATABASE_URL, "worker");
await boss.work<Job>(QUEUE, { pollingIntervalSeconds: 1 }, async ([job]) => {
  if (!job) return;
  const started = Date.now();
  if (job.data.type === "clip") await processClip(db, { storage, critic }, job.data);
  else await processExport(db, storage, job.data);
  console.log(`Finished ${job.data.type} in ${Date.now() - started} ms`);
});
console.log("Worker is ready");

async function stop() {
  // Unfinished work goes back to the queue for the next worker.
  await boss.stop({ graceful: true, timeout: 5_000 });
  process.exit(0);
}
for (const signal of ["SIGTERM", "SIGINT"] as const) process.once(signal, () => void stop());
