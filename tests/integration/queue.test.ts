import { afterAll, expect, test } from "vitest";
import { QUEUE, startBoss, type Job } from "@/server/queue";
import { testDatabaseUrl } from "../support/database";

const [sender, worker] = [
  await startBoss(testDatabaseUrl, "sender"),
  await startBoss(testDatabaseUrl, "worker"),
];
afterAll(() => Promise.all([sender.stop({ graceful: false }), worker.stop({ graceful: false })]));

test("a job sent by the website reaches the worker", async () => {
  const sent: Job = { type: "clip", clipId: crypto.randomUUID(), folder: "users/x" };
  const received = new Promise((resolve) => {
    void worker.work<Job>(QUEUE, { pollingIntervalSeconds: 0.5 }, async ([job]) =>
      resolve(job!.data),
    );
  });
  await sender.send(QUEUE, sent);
  expect(await received).toEqual(sent);
});
