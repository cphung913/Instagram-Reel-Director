import path from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { build, speech } from "@/media/build";
import { hearWith, type Hear } from "@/media/hear";
import { convert } from "@/media/convert";
import { loudness, measure } from "@/media/measure";
import { run } from "@/media/run";
import { inspect, makeClip, otherFfmpeg } from "../support/media";

/** A tone that starts and stops like a voice would. */
const voice = (from: number, to: number, volume = "0dB") =>
  `sine=frequency=300,volume=${volume},volume='between(t,${from},${to})':eval=frame`;

/** A knock on the phone, which fades within a few hundredths of a second. */
const tap = (at: number) => `0.7*sin(2*PI*900*t)*exp(-max(t-${at},0)/0.02)*gte(t,${at})`;
const tone = (from: number, to: number, volume = 0.12) =>
  `${volume}*sin(2*PI*300*t)*between(t,${from},${to})`;
/** Steady room noise at about this level. */
const room = (level: number) => `${10 ** (level / 20) * Math.sqrt(3)}*(random(0)*2-1)`;
const sounds = (...parts: string[]) => `aevalsrc='${parts.join("+")}':s=48000`;

async function take(options: Parameters<typeof makeClip>[0], words = "Stop buying planners.") {
  const original = await makeClip(options);
  const file = path.join(path.dirname(original), "converted.mp4");
  const measured = await measure(original);
  await convert(original, file, measured);
  return { file, seconds: measured.seconds, words };
}

async function built(takes: Awaited<ReturnType<typeof take>>[], hear?: Hear) {
  const folder = path.dirname(takes[0]!.file);
  const output = path.join(folder, "reel.mp4");
  await build(takes, folder, output, hear);
  return output;
}

test("takes are joined in order, with silence cut only where someone speaks", async () => {
  const talking = await take({ seconds: 4, sound: voice(1, 2.5) });
  const wordless = await take({ seconds: 1, sound: null }, "");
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

afterEach(() => vi.unstubAllEnvs());

/** How bright the brightest spot is where captions go, at a moment of the video. */
async function brightest(file: string, at: number) {
  const { stdout } = await run("ffmpeg", [
    ...["-loglevel", "error", "-ss", String(at), "-i", file, "-frames:v", "1", "-vf"],
    "crop=840:300:120:1150,signalstats,metadata=print:key=lavfi.signalstats.YMAX:file=-",
    ...["-f", "null", "-"],
  ]);
  return Number(stdout.match(/YMAX=(\d+)/)![1]);
}

/** Black, so that only captions are bright. */
const dark = ["-vf", "drawbox=color=black:t=fill"];

test("what is said shows while it is said, in the script's spelling, and only in parts with words", async () => {
  const talking = await take({ seconds: 4, sound: voice(1, 3), extra: dark }, "Phoebe stays");
  const wordless = await take({ seconds: 1, extra: dark }, "");
  const asked: string[] = [];
  const hear: Hear = async (file) => {
    asked.push(file);
    return [{ text: "Phebe", start: 1.5, end: 2 }];
  };
  const output = await built([talking, wordless], hear);
  expect(asked).toEqual([talking.file]);
  // The cut starts at 0.85, so the word shows from 0.65 to about 1.55.
  expect(await brightest(output, 0.3)).toBeLessThan(40);
  expect(await brightest(output, 1)).toBeGreaterThan(200);
  expect(await brightest(output, 1.8)).toBeLessThan(40);
  expect(await brightest(output, 2.8)).toBeLessThan(40);
  expect(await brightest(await built([talking]), 1)).toBeLessThan(40);
});

test("captions say what is missing when ffmpeg can't draw them or there is no model", async () => {
  const talking = await take({ seconds: 1 });
  await expect(built([talking], hearWith("/nowhere"))).rejects.toThrow(/pnpm speech-model/);
  vi.stubEnv(
    "PATH",
    await otherFfmpeg('exec "$REAL" "$@"', '"$REAL" "$@" | grep -v " ass "; exit'),
  );
  await expect(built([talking], async () => [])).rejects.toThrow(/can't draw captions/);
  await built([talking]);
});

async function range(sound: string, length = 3) {
  const { file, seconds } = await take({ seconds: length, sound });
  return speech(file, seconds, (await loudness(file))!);
}

test("pauses, and takes without a clear start or end, stay whole", async () => {
  const paused = "sine=frequency=300,volume='lt(t,1)+gt(t,2)':eval=frame";
  expect(await range(paused)).toEqual({ start: 0, end: 3 });
  expect(await range("sine=frequency=300")).toEqual({ start: 0, end: 3 });
  const late = await range(voice(1, 3));
  expect(late.start).toBeCloseTo(0.85, 1);
  expect(late.end).toBe(3);
});

test.each([
  ["a tap as recording starts and another as it stops", [tap(0.13), tap(4.6)]],
  ["a noisy room", [room(-42)]],
  ["taps in a noisy room", [tap(0.13), tap(4.6), room(-42)]],
])("the wait before and after the words is cut despite %s", async (_, noises) => {
  const { start, end } = await range(sounds(tone(1.5, 3.5), ...noises), 5);
  expect(start).toBeCloseTo(1.35, 1);
  expect(end).toBeCloseTo(3.65, 1);
});

test("a very short first or last word is kept, even with a pause beside it", async () => {
  const { start, end } = await range(
    sounds(tone(1, 1.13), tone(2, 3), tone(3.8, 3.93), room(-50)),
    5,
  );
  expect(start).toBeCloseTo(0.85, 1);
  expect(end).toBeCloseTo(4.08, 1);
});

test("nothing is cut when the room is about as loud as the voice", async () => {
  expect(await range(sounds(tone(1, 2), room(-22)))).toEqual({ start: 0, end: 3 });
});

test("a quieter last phrase is kept in a loud room", async () => {
  const { end } = await range(sounds(tone(1, 2), tone(2.5, 3.5, 0.07), room(-28)), 4.5);
  expect(end).toBeGreaterThan(3.5);
});

test("a short sound right after the last word is kept as part of it", async () => {
  const { end } = await range(sounds(tone(1, 2), tone(2.2, 2.25)), 4);
  expect(end).toBeGreaterThan(2.25);
  expect(end).toBeLessThan(2.6);
});

test("background sound of a shot without words isn't raised, only lowered when loud", async () => {
  const after = async (level: number) => {
    const shot = await take({ seconds: 2, sound: sounds(room(level)) }, "");
    return { before: (await loudness(shot.file))!, after: (await loudness(await built([shot])))! };
  };
  const quiet = await after(-38);
  expect(Math.abs(quiet.after - quiet.before)).toBeLessThan(1);
  const loud = await after(-6);
  expect(loud.before).toBeGreaterThan(-10);
  expect(loud.after).toBeLessThan(-12);
});
