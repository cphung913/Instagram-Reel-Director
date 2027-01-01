import type { Word } from "./correct-words";

// How captions look and when they change. First guesses, to tune once real reels exist.

/** The name inside the font file, which is not the file's name. */
const FONT = "Figtree ExtraBold";
export const FONT_FILE =
  "node_modules/@expo-google-fonts/figtree/800ExtraBold/Figtree_800ExtraBold.ttf";
const SIZE = 96;
/** From the bottom of 1920. Instagram covers the lowest fifth with its own text and buttons. */
const ABOVE_BOTTOM = 540;
/** On both sides of 1080, which also keeps clear of the buttons on the right. */
const SIDE = 120;
const OUTLINE = 6;

/** A phrase of this many letters fits on one line, or on two when its letters are wide. */
const LETTERS = 20;
/** A silence this long ends a phrase, in seconds. */
const PAUSE = 0.6;
/** How long a phrase stays when nothing follows it. */
const STAY = 0.4;

export type Phrase = { text: string; start: number; end: number };

/** Groups words into what shows at once, with times that count from `from`, where the take is cut. */
export function phrases(words: Word[], from: number, to: number): Phrase[] {
  const groups: Word[][] = [];
  for (const word of words.filter(({ start, end }) => end > from && start < to)) {
    const group = groups.at(-1);
    const last = group?.at(-1);
    const fits = group && [...group, word].map(({ text }) => text).join(" ").length <= LETTERS;
    if (last && fits && word.start - last.end < PAUSE && !/[.!?…]["”’)]*$/.test(last.text))
      group.push(word);
    else groups.push([word]);
  }
  return groups.map((group, i) => {
    const next = groups[i + 1]?.[0]!.start ?? Infinity;
    return {
      text: group.map(({ text }) => text).join(" "),
      start: Math.max(group[0]!.start, from) - from,
      end: Math.min(group.at(-1)!.end + STAY, next, to) - from,
    };
  });
}

/** The captions in the ASS format, which ffmpeg draws onto the picture. */
export const captionFile = (shown: Phrase[]) => `[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, BackColour, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV
Style: Words, ${FONT}, ${SIZE}, &H00FFFFFF, &H00000000, &H80000000, 1, ${OUTLINE}, 0, 2, ${SIDE}, ${SIDE}, ${ABOVE_BOTTOM}

[Events]
Format: Start, End, Style, Text
${shown.map(({ text, start, end }) => `Dialogue: ${time(start)},${time(end)},Words,${size(text)}${plain(text)}`).join("\n")}
`;

/** Braces and backslashes are commands in this format. */
const plain = (text: string) => text.replaceAll(/[{}\\]/g, "").replaceAll(/\s+/g, " ");

/** Lines only break between words, so a word wider than the screen needs smaller letters. */
function size(text: string) {
  const longest = Math.max(...text.split(" ").map((word) => word.length));
  return longest > LETTERS - 4 ? `{\\fs${Math.floor((SIZE * (LETTERS - 4)) / longest)}}` : "";
}

function time(seconds: number) {
  const hundredths = Math.round(seconds * 100);
  const [hours, minutes, rest] = [
    Math.floor(hundredths / 360_000),
    Math.floor(hundredths / 6000) % 60,
    (hundredths % 6000) / 100,
  ];
  return `${hours}:${String(minutes).padStart(2, "0")}:${rest.toFixed(2).padStart(5, "0")}`;
}
