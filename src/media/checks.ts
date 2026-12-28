import type { Measured } from "./measure";

/** Only these earn "Try again". Anything else is a tip. */
export type Problem = { kind: "sideways" | "unusable" | "sound"; fix: string };

/** Quieter than this and a voice is hard to make out. A starting guess, to tune on real clips. */
const QUIET_LUFS = -35;
const MIN_SECONDS = 0.5;
const MIN_WIDTH = 720;

export function checkClip(
  clip: Measured,
  part: { words: string; targetSeconds: number },
): { problems: Problem[]; tips: string[] } {
  const problems: Problem[] = [];
  const tips: string[] = [];

  if (clip.seconds < MIN_SECONDS)
    problems.push({ kind: "unusable", fix: "The clip stops right away. Film the whole part." });
  if (clip.width > clip.height)
    problems.push({ kind: "sideways", fix: "Film again with the phone upright." });
  if (part.words && clip.loudness === null)
    problems.push({ kind: "sound", fix: "There is no sound. Check the microphone is on." });
  else if (part.words && clip.loudness! < QUIET_LUFS)
    problems.push({ kind: "sound", fix: "Your voice is very quiet. Move closer to the phone." });

  if (clip.seconds > part.targetSeconds * 1.5 + 2)
    tips.push(
      `This take is ${Math.round(clip.seconds)} seconds and the script allows ${part.targetSeconds}.`,
    );
  if (Math.min(clip.width, clip.height) < MIN_WIDTH)
    tips.push("The picture is low resolution and may look soft. Film in 1080p if you can.");
  return { problems, tips };
}
