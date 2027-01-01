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
  const lighting = { seen: "Dark.", verdict: "redo", at: "00:01", fix: "Face the window." };
  const { send, sent } = stubGemini(answered({ ...answer, notes: { ...notes, lighting } }));
  const critique = await openCritic(settings).watch(take);
  expect(critique).toMatchObject({ summary: "It works.", heard: "I stopped using timers." });
  expect(critique.notes).toHaveLength(8);
  expect(critique.notes).toContainEqual({ area: "lighting", ...lighting, at: 1 });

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

test.each([
  ["00:00", 0],
  ["0:01", 1],
  ["00:00.5", 0.5],
  ["01:35", null], // After the end of this take.
  ["00:95", null],
  ["at the start", null],
  ["", null],
  [0.4, null],
  [undefined, null],
])("a moment written as %j is read as %j and never costs the critique", async (at, read) => {
  const pacing = { seen: "Slow.", verdict: "improve", fix: "Pause less." };
  stubGemini(answered({ ...answer, notes: { ...notes, pacing: { ...pacing, at } } }));
  const critique = await openCritic(settings).watch(take);
  expect(critique.notes).toContainEqual({ area: "pacing", ...pacing, at: read });
});

test("a later minute is counted", async () => {
  const pacing = { seen: "Slow.", verdict: "improve", at: "01:35", fix: "Pause less." };
  stubGemini(answered({ ...answer, notes: { ...notes, pacing } }));
  const critique = await openCritic(settings).watch({ ...take, seconds: 100 });
  expect(critique.notes).toContainEqual({ area: "pacing", ...pacing, at: 95 });
});

test("advice of only spaces counts as no advice", async () => {
  const pacing = { seen: "Slow.", verdict: "improve", at: null, fix: "  " };
  stubGemini(answered({ ...answer, notes: { ...notes, pacing } }));
  const { notes: found } = await openCritic(settings).watch(take);
  expect(found.find(({ area }) => area === "pacing")?.fix).toBe("");
});

test("the end of a take may be rounded up, and no further", async () => {
  const pacing = { seen: "Slow.", verdict: "improve", at: "00:10", fix: "Pause less." };
  const energy = { ...pacing, at: "00:11" };
  stubGemini(answered({ ...answer, notes: { ...notes, pacing, energy } }));
  const { notes: found } = await openCritic(settings).watch({ ...take, seconds: 9.6 });
  expect(found.find(({ area }) => area === "pacing")?.at).toBe(10);
  expect(found.find(({ area }) => area === "energy")?.at).toBeNull();
});

test.each([
  [1, 4],
  [150, 2],
  [300, 1],
])("a take of %i seconds is watched at %i pictures a second", async (seconds, fps) => {
  const { sent } = stubGemini(answered(answer));
  await openCritic(settings).watch({ ...take, seconds });
  expect(sent().contents[0].parts[0].videoMetadata).toEqual({ fps });
});

test("the shape sent to Gemini has no defaults, which it doesn't know", async () => {
  const { sent } = stubGemini(answered(answer));
  await openCritic(settings).watch(take);
  const shape = sent().generationConfig.responseJsonSchema;
  expect(shape.properties.notes.properties.hook.required).toContain("at");
  expect(JSON.stringify(shape)).not.toContain('"default"');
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
