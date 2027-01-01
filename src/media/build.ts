import { copyFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { UserError } from "@/server/errors";
import { captionFile, FONT_FILE, phrases } from "./captions";
import { AUDIO, COLOUR, MP4, VIDEO } from "./convert";
import { correctWords } from "./correct-words";
import { canDrawCaptions } from "./filters";
import type { Hear } from "./hear";
import { loudness } from "./measure";
import { run, upload } from "./run";

const FRAME = 1 / 30;
/** Kept before the first word and after the last one, so neither sounds clipped. */
const BREATH = 0.15;
/** How finely the talking is looked for, in seconds. Five minutes of it fit in what `run` keeps. */
const STEP = 0.03;
/** A word holds its level for at least this many steps, even "it" or "up". A tap fades sooner. */
const HOLDS = 3;
/** How far below its loudest moment a sound still holds its level, in dB. */
const FADED = 10;
/** Longer than any tap, however much the room echoes. */
const SURELY_TALKING = 0.4;
/** A short sound further than this from any word isn't part of one. */
const APART = 0.3;
/** How far a room's steady noise wavers above its usual level, in dB, with some to spare. */
const ABOVE_ROOM = 6;
/** How loud Instagram plays videos, in LUFS. */
const TARGET = -14;
/** More than this would mostly make the room's noise louder. */
const MAX_BOOST = 20;

/** `words` is what the script says, and empty for a shot without any. */
export type Take = { file: string; seconds: number; words: string };

/**
 * Joins converted clips into one video: silence cut at both ends, volume evened out. With `hear`,
 * what is said shows as captions.
 */
export async function build(takes: Take[], folder: string, output: string, hear?: Hear) {
  if (hear) {
    if (!(await canDrawCaptions()))
      throw new UserError(
        "The worker's ffmpeg can't draw captions. Install ffmpeg-full as the README says, restart the worker and try again, or build the reel without captions.",
      );
    // Apart from the takes, because every file in the folder of fonts is read into memory.
    await mkdir(fontsIn(folder), { recursive: true });
    await copyFile(FONT_FILE, path.join(fontsIn(folder), "captions.ttf"));
  }
  const names: string[] = [];
  for (const [i, take] of takes.entries()) {
    const name = `cut-${i}.mov`;
    const captions = path.join(folder, `captions-${i}.ass`);
    await cut(take, path.join(folder, name), hear && { hear, file: captions });
    names.push(name);
  }
  const list = path.join(folder, "cuts.txt");
  await writeFile(list, names.map((name) => `file ${name}\n`).join(""));
  await run("ffmpeg", [
    ...["-y", "-nostats", "-loglevel", "error", "-f", "concat", "-i", list],
    ...["-c:v", "copy", "-video_track_timescale", "30000", ...AUDIO, ...MP4, output],
  ]);
}

async function cut(
  { file, seconds, words }: Take,
  output: string,
  captions?: { hear: Hear; file: string },
) {
  const speaks = Boolean(words);
  const volume = await loudness(file);
  const { start, end } =
    speaks && volume !== null ? await speech(file, seconds, volume) : { start: 0, end: seconds };
  const picture = ["fps=30", "tpad=stop_mode=clone:stop_duration=1"];
  // Without words in the script there is only background, which could be a song or someone passing.
  if (captions && speaks && volume !== null) {
    const folder = path.dirname(captions.file);
    const said = correctWords(await captions.hear(file, folder), words);
    await writeFile(captions.file, captionFile(phrases(said, start, end)));
    picture.push(`ass=${quoted(captions.file)}:fontsdir=${quoted(fontsIn(folder))}`);
  }
  picture.push("format=yuv420p", COLOUR);
  const frames = Math.max(Math.round((end - start) / FRAME), 1);
  // Without words there is only background, which stays as filmed unless it would drown the voice.
  const boost = volume === null ? 0 : Math.min(TARGET - volume, speaks ? MAX_BOOST : 0);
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
    ...["-vf", picture.join(",")],
    // The sound stays uncompressed until the end, because joining compressed sound clicks.
    ...["-af", sound.join(","), ...VIDEO, "-c:a", "pcm_s16le", "-ar", "48000", "-ac", "2", output],
  ]);
}

const fontsIn = (folder: string) => path.join(folder, "fonts");

/** A path inside a filter, where ffmpeg gives quotes, colons and backslashes a meaning, twice. */
const quoted = (file: string) =>
  file.replaceAll(/[\\':]/g, "\\$&").replaceAll(/[\\'[\],;]/g, "\\$&");

/**
 * Where the talking starts and ends. Pauses in between stay as they are. When in doubt it cuts less,
 * because a pause left in is a smaller fault than a lost word.
 */
export async function speech(file: string, seconds: number, volume: number) {
  const levels = await loudnessOverTime(file);
  // The quietest moments are the room. Where nobody pauses they are part of the voice, so the limit
  // stays well below the voice as a whole.
  const room = levels.toSorted((a, b) => a - b)[Math.floor(levels.length * 0.05)] ?? -Infinity;
  const limit = Math.max(volume - 25, Math.min(room + ABOVE_ROOM, volume - 10));
  const sounds = soundsAbove(limit, levels);
  let first = sounds.findIndex(isWord);
  let last = sounds.findLastIndex(isWord);
  // Nothing but noise was found, so nothing is cut.
  if (first === -1) return { start: 0, end: seconds };
  // A short sound right beside a word may be part of it, such as the "t" at the end of "that".
  while (first > 0 && sounds[first]!.start - sounds[first - 1]!.end < APART) first--;
  while (last < sounds.length - 1 && sounds[last + 1]!.start - sounds[last]!.end < APART) last++;
  return {
    start: Math.max(sounds[first]!.start - BREATH, 0),
    end: Math.min(sounds[last]!.end + BREATH, seconds),
  };
}

type Sound = { start: number; end: number; levels: number[] };

function isWord({ levels }: Sound) {
  const loudest = Math.max(...levels);
  const held = levels.filter((level) => level > loudest - FADED);
  return held.length >= HOLDS || levels.length >= SURELY_TALKING / STEP;
}

/** Stretches louder than the limit, in seconds. */
function soundsAbove(limit: number, levels: number[]): Sound[] {
  const sounds: Sound[] = [];
  for (const [i, level] of levels.entries()) {
    if (level <= limit) continue;
    const [start, end] = [i * STEP, (i + 1) * STEP];
    const before = sounds.at(-1);
    if (before && start - before.end < STEP / 2) {
      before.end = end;
      before.levels.push(level);
    } else sounds.push({ start, end, levels: [level] });
  }
  return sounds;
}

/** The average level of each step in dB. Averages, because noise has peaks far above its level. */
async function loudnessOverTime(file: string) {
  const measured = "lavfi.astats.Overall.RMS_level";
  const { stdout } = await run("ffmpeg", [
    ...["-nostats", "-loglevel", "error", ...upload(file), "-map", "0:a:0", "-af"],
    [
      // Rumble below any voice, such as wind or a hand on the phone.
      "aresample=48000,highpass=f=100",
      `asetnsamples=n=${48_000 * STEP}`,
      "astats=metadata=1:reset=1:measure_perchannel=none:measure_overall=RMS_level",
      `ametadata=print:key=${measured}:file=-`,
    ].join(","),
    ...["-f", "null", "-"],
  ]);
  return [...stdout.matchAll(/RMS_level=(\S+)/g)].map(([, level]) =>
    level === "-inf" ? -Infinity : Number(level),
  );
}
