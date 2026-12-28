import path from "node:path";
import { expect, test } from "vitest";
import { build, speech } from "@/media/build";
import { convert } from "@/media/convert";
import { loudness, measure } from "@/media/measure";
import { run } from "@/media/run";
import { inspect, makeClip } from "../support/media";

/** A tone that starts and stops like a voice would. */
const voice = (from: number, to: number, volume = "0dB") =>
  `sine=frequency=300,volume=${volume},volume='between(t,${from},${to})':eval=frame`;

async function take(options: Parameters<typeof makeClip>[0], speaks = true) {
  const original = await makeClip(options);
  const file = path.join(path.dirname(original), "converted.mp4");
  const measured = await measure(original);
  await convert(original, file, measured);
  return { file, seconds: measured.seconds, speaks };
}

async function built(takes: Awaited<ReturnType<typeof take>>[]) {
  const folder = path.dirname(takes[0]!.file);
  const output = path.join(folder, "reel.mp4");
  await build(takes, folder, output);
  return output;
}

test("takes are joined in order, with silence cut only where someone speaks", async () => {
  const talking = await take({ seconds: 4, sound: voice(1, 2.5) });
  const wordless = await take({ seconds: 1, sound: null }, false);
  const output = await built([talking, wordless]);
  const { video, audio, seconds } = await inspect(output);
  // 1.5 seconds of voice with 0.15 on each side, then the whole second take.
  expect(seconds).toBeGreaterThan(2.7);
  expect(seconds).toBeLessThan(2.95);
  expect(video).toMatchObject({
    ...{ width: 1080, height: 1920, codec_name: "h264", pix_fmt: "yuv420p" },
    ...{ avg_frame_rate: "30/1", color_transfer: "bt709", nb_frames: String(54 + 30) },
  });
  expect(audio).toMatchObject({ codec_name: "aac", sample_rate: "48000", channels: 2 });
  // The voice comes first and the silent take last.
  const { stderr } = await run("ffmpeg", [
    ...["-i", output, "-af", "silencedetect=noise=-40dB:duration=0.5", "-f", "null", "-"],
  ]);
  const silence = Number(stderr.match(/silence_start: ([\d.]+)/)![1]);
  expect(silence).toBeCloseTo(1.65, 1);
});

test("a quiet and a loud take come out about as loud as each other", async () => {
  const quiet = await built([await take({ seconds: 2, sound: voice(0, 2, "-8dB") })]);
  const loud = await built([await take({ seconds: 2, sound: voice(0, 2, "6dB") })]);
  const [a, b] = [(await loudness(quiet))!, (await loudness(loud))!];
  expect(Math.abs(a - b)).toBeLessThan(1.5);
  expect(a).toBeGreaterThan(-17);
  expect(a).toBeLessThan(-12);
});

test("pauses, and takes without a clear start or end, stay whole", async () => {
  const range = async (sound: string) => {
    const { file, seconds } = await take({ seconds: 3, sound });
    return speech(file, seconds, (await loudness(file))!);
  };
  const paused = "sine=frequency=300,volume='lt(t,1)+gt(t,2)':eval=frame";
  expect(await range(paused)).toEqual({ start: 0, end: 3 });
  expect(await range("sine=frequency=300")).toEqual({ start: 0, end: 3 });
  const late = await range(voice(1, 3));
  expect(late.start).toBeCloseTo(0.85, 1);
  expect(late.end).toBe(3);
});
