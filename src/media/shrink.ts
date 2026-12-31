import { MP4 } from "./convert";
import { run, upload } from "./run";

const SOUND_KBPS = 64;
const BEST_KBPS = 1500;
/** Leaves room for what the MP4 itself adds, and for moments that need more than the average. */
const SPARE = 0.85;

/** Makes a copy that stays under `maxBytes`, for sending to a service that watches it. */
export async function shrink(input: string, output: string, seconds: number, maxBytes: number) {
  const fits = Math.floor((maxBytes * 8 * SPARE) / seconds / 1000) - SOUND_KBPS;
  const rate = `${Math.min(BEST_KBPS, fits)}k`;
  await run("ffmpeg", [
    ...["-y", "-nostats", "-loglevel", "error", ...upload(input)],
    ...["-map", "0:v:0", "-map", "0:a:0", "-vf", "scale=720:1280,fps=10"],
    ...["-c:v", "libx264", "-preset", "veryfast", "-crf", "26", "-maxrate", rate, "-bufsize", rate],
    ...["-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", `${SOUND_KBPS}k`, "-ac", "1", ...MP4, output],
  ]);
}
