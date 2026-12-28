import { writeFile } from "node:fs/promises";
import path from "node:path";
import { beforeEach, expect, test, vi } from "vitest";
import { convert } from "@/media/convert";
import { measure } from "@/media/measure";
import { inspect, makeClip } from "../support/media";

beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));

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
  const { run } = await import("@/media/run");
  await run("ffmpeg", ["-display_rotation", "90", "-i", flat, "-c", "copy", phone]);
  expect(await measure(phone)).toMatchObject({ width: 360, height: 640 });
  expect((await converted(phone)).video).toMatchObject(standard);
});

test("HDR from a phone becomes standard colour", async () => {
  const hdr = await makeClip({
    name: "hdr.mov",
    extra: [
      ...["-pix_fmt", "yuv420p10le", "-color_trc", "arib-std-b67"],
      ...["-color_primaries", "bt2020", "-colorspace", "bt2020nc"],
    ],
  });
  expect((await measure(hdr)).hdr).toBe("arib-std-b67");
  expect((await converted(hdr)).video).toMatchObject(standard);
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
  const file = path.join(path.dirname(real), "original");
  await writeFile(file, `#EXTM3U\n#EXT-X-TARGETDURATION:1\n#EXTINF:1,\n${real}\n#EXT-X-ENDLIST\n`);
  await expect(measure(file)).rejects.toThrow("couldn't be read");
  await writeFile(file, `ffconcat version 1.0\nfile clip.mp4\n`);
  await expect(measure(file)).rejects.toThrow("couldn't be read");
});
