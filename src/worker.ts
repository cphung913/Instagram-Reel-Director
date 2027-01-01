import { connect } from "@/db/client";
import { parseWorkerEnv } from "@/env";
import { canConvertHdr, canDrawCaptions } from "@/media/filters";
import { hasSpeechModel, hearWith } from "@/media/hear";
import { isStopping, stopPrograms } from "@/media/run";
import { processClip, processCritique } from "@/server/clips";
import { openCritic } from "@/server/critic";
import { processExport } from "@/server/exports";
import { logError } from "@/server/log";
import { CRITIQUES, QUEUE, queueWith, startBoss, type Job } from "@/server/queue";
import { openStorage } from "@/server/storage";
import { clearWorkFolders } from "@/server/work-folder";

// Runs next to the website and does the slow video work: one take or reel at a time, and next to it
// one critique at a time.

/** Shorter than the ten seconds that Docker gives a program to stop. */
const STOP_MS = 5_000;

const settings = parseWorkerEnv(process.env);
await checkFfmpeg();
clearWorkFolders();
const { db } = connect(settings.DATABASE_URL);
const storage = openStorage(settings);
const critic = openCritic(settings);
const hear = hearWith(settings.SPEECH_MODEL_DIR);
const boss = await startBoss(settings.DATABASE_URL, "worker");
const queue = queueWith(boss);

let giveUp: () => void;
const stopped = new Promise<never>((_, reject) => {
  giveUp = () => reject(new Error("The worker is stopping"));
});
stopped.catch(() => {});

for (const name of [QUEUE, CRITIQUES])
  await boss.work<Job>(name, { pollingIntervalSeconds: 1 }, async ([job]) => {
    if (!job) return;
    const started = Date.now();
    try {
      // Not every wait can be cut short, such as the one for Gemini.
      await Promise.race([work(job.data), stopped]);
    } catch (error) {
      if (!isStopping()) throw error;
      // As a new job, because the queue gives up on one that was interrupted a few times.
      await queue.send(job.data);
      return;
    }
    console.log(`Finished ${job.data.type} in ${Date.now() - started} ms`);
  });
for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"] as const)
  process.on(signal, () => void stop());
console.log("Worker is ready");

function work(job: Job) {
  switch (job.type) {
    case "clip":
      return processClip(db, { storage, queue }, job);
    case "export":
      return processExport(db, { storage, hear }, job);
    case "critique":
      return processCritique(db, { storage, critic }, job);
  }
}

/** Puts unfinished work back in the queue for the next worker. */
async function stop() {
  // A terminal can send the same Ctrl-C twice.
  if (isStopping()) return;
  const idle = Promise.all([QUEUE, CRITIQUES].map((name) => boss.offWork(name)));
  stopPrograms();
  giveUp();
  // Without the database nothing can be put back, and the queue notices by itself after a minute.
  const late = new Promise((resolve) => setTimeout(resolve, STOP_MS));
  await Promise.race([idle.then(() => boss.stop({ graceful: false })), late]).catch((error) =>
    logError("Stopping the queue failed", error),
  );
  clearWorkFolders();
  process.exit(0);
}

async function checkFfmpeg() {
  const install = 'See "Video on a Mac" in the README.';
  try {
    if (!(await canConvertHdr()))
      console.log(
        `This ffmpeg can't convert HDR, which iPhones film in, so HDR takes will fail. On a Mac, ffmpeg-full can. ${install}`,
      );
    if (!(await canDrawCaptions()))
      console.log(`This ffmpeg can't draw captions. On a Mac, ffmpeg-full can. ${install}`);
    if (!hasSpeechModel(settings.SPEECH_MODEL_DIR))
      console.log("Captions need a speech model, which isn't here. Run pnpm speech-model.");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    console.log(`ffmpeg isn't installed, or isn't on the PATH. The worker needs it. ${install}`);
    process.exit(1);
  }
}
