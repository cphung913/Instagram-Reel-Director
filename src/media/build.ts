import { writeFile } from "node:fs/promises";
import path from "node:path";
import { AUDIO, COLOUR, MP4, VIDEO } from "./convert";
import { loudness } from "./measure";
import { run, upload } from "./run";

const FRAME = 1 / 30;
/** Kept before the first word and after the last one, so neither sounds clipped. */
const BREATH = 0.15;
/** How loud Instagram plays videos, in LUFS. */
const TARGET = -14;
/** More than this would mostly make the room's noise louder. */
const MAX_BOOST = 20;

export type Take = { file: string; seconds: number; speaks: boolean };

/** Joins converted clips into one video: silence cut at both ends, volume evened out. */
export async function build(takes: Take[], folder: string, output: string) {
  const names: string[] = [];
  for (const [i, take] of takes.entries()) {
    const name = `cut-${i}.mov`;
    await cut(take, path.join(folder, name));
    names.push(name);
  }
  const list = path.join(folder, "cuts.txt");
  await writeFile(list, names.map((name) => `file ${name}\n`).join(""));
  await run("ffmpeg", [
    ...["-y", "-nostats", "-loglevel", "error", "-f", "concat", "-i", list],
    ...["-c:v", "copy", "-video_track_timescale", "30000", ...AUDIO, ...MP4, output],
  ]);
}

async function cut({ file, seconds, speaks }: Take, output: string) {
  const volume = await loudness(file);
  const { start, end } =
    speaks && volume !== null ? await speech(file, seconds, volume) : { start: 0, end: seconds };
  const frames = Math.max(Math.round((end - start) / FRAME), 1);
  const boost = volume === null ? 0 : Math.min(TARGET - volume, MAX_BOOST);
  const sound = [
    "aresample=48000:async=1:first_pts=0",
    `volume=${boost.toFixed(2)}dB`,
    // Catches the peaks that would distort. Its own volume change is off.
    "alimiter=limit=0.84:level=false",
    "apad",
  ];
  await run("ffmpeg", [
    ...["-y", "-nostats", "-loglevel", "error", "-ss", start.toFixed(3), ...upload(file)],
    ...["-map", "0:v:0", "-map", "0:a:0", "-t", String(frames * FRAME)],
    ...["-vf", `fps=30,tpad=stop_mode=clone:stop_duration=1,format=yuv420p,${COLOUR}`],
    // The sound stays uncompressed until the end, because joining compressed sound clicks.
    ...["-af", sound.join(","), ...VIDEO, "-c:a", "pcm_s16le", "-ar", "48000", "-ac", "2", output],
  ]);
}

/** Where the talking starts and ends. Pauses in between stay as they are. */
export async function speech(file: string, seconds: number, volume: number) {
  // Relative to the voice, so a quiet speaker isn't taken for silence.
  const { stderr } = await run("ffmpeg", [
    ...["-nostats", ...upload(file), "-map", "0:a:0"],
    ...["-af", `silencedetect=noise=${(volume - 20).toFixed(1)}dB:duration=0.3`, "-f", "null", "-"],
  ]);
  const times = (name: string) =>
    [...stderr.matchAll(new RegExp(`${name}: (-?[\\d.]+)`, "g"))].map((match) => Number(match[1]));
  const [starts, ends] = [times("silence_start"), times("silence_end")];
  const opening = starts[0] !== undefined && starts[0] <= 0.05 ? ends[0] : undefined;
  const last = starts.at(-1);
  // Silence that lasts to the end of the file has no end of its own in some versions.
  const closes = last !== undefined && last > 0.05 && (ends[starts.length - 1] ?? seconds);
  const start = Math.max((opening ?? 0) - BREATH, 0);
  const end = closes && closes >= seconds - 0.1 ? Math.min(last! + BREATH, seconds) : seconds;
  // Nothing but noise was found, so nothing is cut.
  return end - start < 0.3 ? { start: 0, end: seconds } : { start, end };
}
