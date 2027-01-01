import { stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { beforeEach, expect, test, vi } from "vitest";
import { run } from "@/media/run";
import { convert } from "@/media/convert";
import { measure } from "@/media/measure";
import { shrink } from "@/media/shrink";
import { inspect, makeClip, otherFfmpeg } from "../support/media";

beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));

/** The label phones give HDR video. */
const HLG = "setparams=colorspace=bt2020nc:color_primaries=bt2020:color_trc=arib-std-b67";

async function converted(file: string) {
  const output = path.join(path.dirname(file), "converted.mp4");
  await convert(file, output, await measure(file));
  return inspect(output);
}

const standard = {
  width: 1080,
  height: 1920,
  codec_name: "h264",
  pix_fmt: "yuv420p",
  avg_frame_rate: "30/1",
  color_transfer: "bt709",
  color_primaries: "bt709",
  color_space: "bt709",
};

test("a phone's rotated video counts as upright", async () => {
  const flat = await makeClip({ size: "640x360" });
  expect(await measure(flat)).toMatchObject({ width: 640, height: 360 });
  // Phones store the picture lying down with a note on how to turn it.
  const phone = path.join(path.dirname(flat), "phone.mp4");
  await run("ffmpeg", ["-display_rotation", "90", "-i", flat, "-c", "copy", phone]);
  expect(await measure(phone)).toMatchObject({ width: 360, height: 640 });
  expect((await converted(phone)).video).toMatchObject(standard);
});

test("HDR from a phone becomes standard colour", async () => {
  const hdr = await makeClip({
    name: "hdr.mov",
    extra: ["-pix_fmt", "yuv420p10le", "-vf", HLG],
  });
  expect((await measure(hdr)).hdr).toBe("arib-std-b67");
  expect((await converted(hdr)).video).toMatchObject(standard);
});

test("an ffmpeg that can't convert HDR is named, with what to do about it", async () => {
  const hdr = await makeClip({ name: "hdr.mov", extra: ["-pix_fmt", "yuv420p10le", "-vf", HLG] });
  const plain = await makeClip();
  const withoutZscale = '"$REAL" "$@" | grep -v zscale; exit';
  vi.stubEnv("PATH", await otherFfmpeg('exec "$REAL" "$@"', withoutZscale));
  try {
    await expect(converted(hdr)).rejects.toThrow(/HDR.*ffmpeg-full/);
    expect((await converted(plain)).video).toMatchObject(standard);
  } finally {
    vi.unstubAllEnvs();
  }
});

test("white in an HDR clip stays bright", async () => {
  const folder = path.dirname(await makeClip());
  const [white, output] = [path.join(folder, "white.mov"), path.join(folder, "white.mp4")];
  await run("ffmpeg", [
    // 721 of 1023 is where HLG puts the white of a sheet of paper.
    ...["-f", "lavfi", "-i", "color=size=360x640:rate=25,format=yuv420p10le"],
    ...["-vf", `geq=lum=721:cb=512:cr=512,${HLG}`],
    ...["-t", "0.5", "-c:v", "libx264", "-pix_fmt", "yuv420p10le", white],
  ]);
  await convert(white, output, await measure(white));
  const { stdout } = await run("ffprobe", [
    ...["-v", "error", "-f", "lavfi", "-i", `movie=${output},signalstats`],
    ...["-show_entries", "frame_tags=lavfi.signalstats.YAVG", "-of", "csv=p=0"],
  ]);
  const brightness = (parseFloat(stdout) - 16) / 219;
  expect(brightness).toBeGreaterThan(0.7);
  expect(brightness).toBeLessThan(0.95);
});

test("a clip that is far too long or large is turned away before it is read through", async () => {
  await expect(
    measure(await makeClip({ seconds: 301, rate: 1, size: "32x64", sound: null })),
  ).rejects.toThrow("5 minutes");
  await expect(measure(await makeClip({ seconds: 0.1, size: "4320x7680" }))).rejects.toThrow("4K");
});

test("a recording without a length says what to do", async () => {
  const file = path.join(path.dirname(await makeClip()), "live.mkv");
  await run("ffmpeg", ["-i", await makeClip(), "-c", "copy", "-live", "1", file]);
  await expect(measure(file)).rejects.toThrow("doesn't say how long");
});

test("a clip without sound gets a silent track of the same length", async () => {
  const { video, audio, seconds } = await converted(await makeClip({ sound: null, seconds: 2 }));
  expect(video).toMatchObject(standard);
  expect(audio.codec_name).toBe("aac");
  expect(seconds).toBeCloseTo(2, 0);
});

test("details the phone stored, such as the location, are left out of the copy", async () => {
  const file = await makeClip({
    extra: ["-metadata", "location=+37.0-122.0/", "-metadata", "title=Mine"],
  });
  expect(JSON.stringify((await inspect(file)).tags)).toContain("Mine");
  expect(JSON.stringify((await converted(file)).tags)).not.toMatch(/Mine|37\.0/);
});

test("loudness tells speech, a whisper and silence apart", async () => {
  const loudness = async (volume: string) =>
    (await measure(await makeClip({ sound: `sine=frequency=300,volume=${volume}` }))).loudness;
  expect(await loudness("0dB")).toBeGreaterThan(-35);
  expect(await loudness("-30dB")).toBeLessThan(-35);
  expect(await loudness("0")).toBeNull();
});

test("a playlist posing as a video isn't followed", async () => {
  const real = await makeClip();
  // ffmpeg refuses other names for this kind of list anyway, which would prove nothing.
  const file = path.join(path.dirname(real), "original.m3u8");
  await writeFile(file, `#EXTM3U\n#EXT-X-TARGETDURATION:1\n#EXTINF:1,\n${real}\n#EXT-X-ENDLIST\n`);
  await expect(measure(file)).rejects.toThrow("couldn't be read");
  await writeFile(file, `ffconcat version 1.0\nfile clip.mp4\n`);
  await expect(measure(file)).rejects.toThrow("couldn't be read");
});

test("the copy sent to the AI stays under the size limit and keeps its sound", async () => {
  // Noise is the hardest picture to make small.
  const noisy = await makeClip({ seconds: 6, extra: ["-vf", "noise=alls=100:allf=t"] });
  const small = `${noisy}.small.mp4`;
  await shrink(noisy, small, 6, 500_000);
  expect((await stat(small)).size).toBeLessThan(500_000);
  const { video, audio, seconds } = await inspect(small);
  expect(video).toMatchObject({ width: 720, height: 1280 });
  expect(audio.codec_name).toBe("aac");
  expect(seconds).toBeCloseTo(6, 0);
});
