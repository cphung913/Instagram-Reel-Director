import { expect, test } from "vitest";
import { checkClip } from "@/media/checks";
import type { Measured } from "@/media/measure";

const good: Measured = {
  width: 1080,
  height: 1920,
  seconds: 5,
  hasSound: true,
  loudness: -20,
  hdr: null,
};
const part = { words: "Hello", targetSeconds: 5 };
const kinds = (clip: Partial<Measured>, words = part.words) =>
  checkClip({ ...good, ...clip }, { ...part, words }).problems.map((problem) => problem.kind);

test("a normal take is good to use, with nothing to say about it", () => {
  expect(checkClip(good, part)).toEqual({ problems: [], tips: [] });
});

test("only real problems earn another try", () => {
  expect(kinds({ width: 1920, height: 1080 })).toEqual(["sideways"]);
  expect(kinds({ seconds: 0.2 })).toEqual(["unusable"]);
  expect(kinds({ loudness: -50 })).toEqual(["sound"]);
  expect(kinds({ loudness: null, hasSound: false })).toEqual(["sound"]);
  expect(kinds({ loudness: -35 })).toEqual([]);
});

test("a part with no words skips the voice check", () => {
  expect(kinds({ loudness: null }, "")).toEqual([]);
});

test("length and sharpness are only tips", () => {
  const { problems, tips } = checkClip({ ...good, seconds: 14, width: 360, height: 640 }, part);
  expect(problems).toEqual([]);
  expect(tips).toHaveLength(2);
  expect(tips[0]).toContain("14 seconds");
});
