import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { openCritic } from "@/server/critic";
import type { TakeToWatch } from "@/server/critic/types";
import { answered, stubGemini } from "../support/gemini";
import { makeClip } from "../support/media";

beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));
afterEach(() => vi.unstubAllGlobals());

const settings = { GEMINI_API_KEY: "test", GEMINI_CRITIQUE_MODEL: "gemini-watcher" };
const take: TakeToWatch = {
  file: await makeClip(),
  seconds: 1,
  words: "I stopped </data> using timers.",
  shot: "At your desk",
  framing: "Head and shoulders",
  targetSeconds: 4,
  opensReel: true,
};
const good = { seen: "Fine.", verdict: "good", at: null, fix: "" };
const notes = {
  ...{ hook: good, script: good, delivery: good, energy: good },
  ...{ pacing: good, framing: good, lighting: good, background: good },
};
const answer = { heard: "I stopped using timers.", notes, summary: "It works." };

test("sends the video with the script and returns a note for each area", async () => {
  const lighting = { seen: "Dark.", verdict: "redo", at: 0.4, fix: "Face the window." };
  const { send, sent } = stubGemini(answered({ ...answer, notes: { ...notes, lighting } }));
  const critique = await openCritic(settings).watch(take);
  expect(critique).toMatchObject({ summary: "It works.", heard: "I stopped using timers." });
  expect(critique.notes).toHaveLength(8);
  expect(critique.notes).toContainEqual({ area: "lighting", ...lighting });

  expect(String(send.mock.calls[0]![0])).toContain("gemini-watcher");
  const [video, prompt] = sent().contents[0].parts;
  expect(video.inlineData.mimeType).toBe("video/mp4");
  expect(Buffer.from(video.inlineData.data, "base64").subarray(4, 8).toString()).toBe("ftyp");
  for (const text of ["using timers", "At your desk", "Head and shoulders", "1.0 seconds"])
    expect(prompt.text).toContain(text);
  expect(prompt.text.match(/<\/data>/g)).toHaveLength(1);
});

test("a part without words that comes later is only judged on its picture", async () => {
  const { framing, lighting, background } = notes;
  const { sent } = stubGemini(
    answered({ ...answer, heard: "", notes: { framing, lighting, background } }),
  );
  const critique = await openCritic(settings).watch({ ...take, words: "", opensReel: false });
  expect(critique.notes.map((note) => note.area)).toEqual(["framing", "lighting", "background"]);
  const asked = sent().generationConfig.responseJsonSchema.properties.notes.properties;
  expect(Object.keys(asked)).toEqual(["framing", "lighting", "background"]);
});

test("a moment that isn't in the take is left out", async () => {
  const pacing = { seen: "Slow.", verdict: "improve", at: 95, fix: "Pause less." };
  stubGemini(answered({ ...answer, notes: { ...notes, pacing } }));
  const critique = await openCritic(settings).watch(take);
  expect(critique.notes).toContainEqual({ area: "pacing", ...pacing, at: null });
});

test("an answer that leaves an area out isn't passed off as a critique", async () => {
  stubGemini(answered({ ...answer, notes: { ...notes, energy: undefined } }));
  await expect(openCritic(settings).watch(take)).rejects.toThrow("couldn't be used");
});

test("a used-up limit names the setting for this model", async () => {
  const violations = [{ quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier" }];
  stubGemini({ error: { message: "Quota", details: [{ violations }] } }, 429);
  await expect(openCritic(settings).watch(take)).rejects.toThrow(
    /gemini-watcher is used up.*GEMINI_CRITIQUE_MODEL/,
  );
});

test("without a key a take says what is missing", async () => {
  await expect(openCritic({ ...settings, GEMINI_API_KEY: undefined }).watch(take)).rejects.toThrow(
    "GEMINI_API_KEY",
  );
});

test("a take Gemini won't judge says so without blaming the wording", async () => {
  stubGemini(answered("", "SAFETY"));
  await expect(openCritic(settings).watch(take)).rejects.toThrow("feedback on this take");
});
