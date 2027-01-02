import { readFileSync } from "node:fs";

/** A word and when it was said, in seconds. */
export type Word = { text: string; start: number; end: number };

const WORD_LIST = "node_modules/word-list/words.txt";
/** How alike two spellings must be to count as the same word, from 0 to 1. */
const ALIKE = 0.6;
/** Shorter words differ too easily. */
const LETTERS_TO_COMPARE = 4;
/** One word can be heard as several, such as "2024" as "twenty twenty four". */
const MOST_HEARD = 6;
/** And several as one, such as "a lot" as "alot". */
const MOST_WRITTEN = 3;
/** Longer ones are read out digit by digit, as are ones that start with a zero. */
const MOST_DIGITS = 12;
const HESITATIONS = new Set(["um", "umm", "uh", "uhm", "erm", "hmm", "mm"]);

const SMALL =
  "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(
    " ",
  );
const TENS = "twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
const LARGE = [
  [1_000_000_000, "billion"],
  [1_000_000, "million"],
  [1000, "thousand"],
  [100, "hundred"],
] as const;
const COUNTS = new Set([...SMALL, ...TENS, ...LARGE.map(([, name]) => name)]);
/** Words that sound the same, so only the script knows which one was said. */
const SAME_SOUND = [
  "their there theyre",
  "your youre",
  "then than",
  "whos whose",
  "to too",
  "where wear",
].map((words) => words.split(" "));
/** Left out of the word list, which has no names. */
const NAMED_DAYS =
  /^((mon|tues|wednes|thurs|fri|satur|sun)day|january|february|april|june|july|september|october|november|december)s?$/;
const ENDING = /(s|es|d|ed)$/;
/** What turns a word into another one, often its opposite. */
const PREFIX =
  /^(un|under|over|up|down|out|in|im|re|de|dis|mis|non|pre|pro|anti|counter|super|sub|hyper|hypo)/;

/**
 * Gives the words that were heard the script's spelling. What was said wins: words that were left out
 * don't come back, and added ones stay. Two ordinary words are never taken for each other, however
 * alike, because "should" for "shouldn't" turns a sentence around. What gets corrected are names, and
 * sounds that the model wrote down as no word at all.
 */
export function correctWords(heard: Word[], script: string): Word[] {
  const written = script.split(/\s+/).flatMap((word) => {
    const text = word.replaceAll(
      /\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}|\u{FE0F}|\u{200D}/gu,
      "",
    );
    const spoken = spokenForms(text);
    return spoken[0] ? [{ text, spoken, number: hasNumber(text), ordinary: isOrdinary(text) }] : [];
  });
  const said = heard.map((word) => ({
    ...word,
    letters: spokenForms(word.text)[0]!,
    number: hasNumber(word.text),
    ordinary: isOrdinary(word.text),
  }));

  // The cheapest way to pair up the first `i` written and the first `j` heard words.
  type Step = { cost: number; i: number; j: number; same: boolean };
  const best: Step[][] = [];
  for (let i = 0; i <= written.length; i++) {
    best.push([]);
    for (let j = 0; j <= said.length; j++) {
      const row = best[i]!;
      let step: Step = { cost: i || j ? Infinity : 0, i: 0, j: 0, same: false };
      const consider = (cost: number, from: { i: number; j: number }, same: boolean) => {
        const total = best[from.i]![from.j]!.cost + cost;
        if (total < step.cost) step = { cost: total, ...from, same };
      };
      if (i) consider(1, { i: i - 1, j }, false);
      if (j) consider(1, { i, j: j - 1 }, false);
      for (let a = 1; a <= Math.min(i, MOST_WRITTEN); a++) {
        const group = written.slice(i - a, i);
        const spoken = group.map((word) => word.spoken);
        const forms = a === 1 ? spoken[0]! : [spoken.map((ways) => ways[0]!).join("")];
        const longest = Math.max(...forms.map((form) => form.length)) / ALIKE;
        let sound = "";
        let number = group.some((word) => word.number);
        let ordinary = group.every((word) => word.ordinary);
        for (let b = 1; b <= Math.min(j, a === 1 ? MOST_HEARD : 1); b++) {
          const word = said[j - b]!;
          sound = word.letters + sound;
          number ||= word.number;
          ordinary &&= word.ordinary;
          if (sound.length > longest) break;
          // Only a piece of a longer number, such as the "one" of "twenty one" where the script has "1".
          // In "3 million" the script has the next word too.
          const piece = (
            [
              [said[j - b - 1], written[i - a - 1]],
              [said[j], written[i]],
            ] as const
          ).some(
            ([next, scripted]) =>
              next && COUNTS.has(next.letters) && !scripted?.spoken.includes(next.letters),
          );
          if (piece && /\d/.test(group[0]!.text)) continue;
          const cost = difference(forms, sound, number, ordinary);
          // Words that only joined in cost as much as leaving them out. Otherwise "I" would vanish
          // into a long word after it.
          if (cost !== null) consider(cost && cost + a + b - 2, { i: i - a, j: j - b }, true);
        }
      }
      row.push(step);
    }
  }

  const words: Word[] = [];
  let [i, j] = [written.length, said.length];
  while (i || j) {
    const step = best[i]![j]!;
    const from = said[step.j];
    if (step.same)
      words.unshift(
        ...spread(
          written.slice(step.i, i).map((word) => word.text),
          from!.start,
          said[j - 1]!.end,
        ),
      );
    else if (step.j < j && from!.letters && !HESITATIONS.has(from!.letters))
      words.unshift({ text: from!.text, start: from!.start, end: from!.end });
    [i, j] = [step.i, step.j];
  }
  return words;
}

/** How much a word sounds unlike one of its forms, from 0 to 1, or null when it is another word. */
function difference(
  forms: string[],
  sound: string,
  number: boolean,
  ordinary: boolean,
): number | null {
  if (forms.includes(sound)) return 0;
  // A number is either right or another number.
  if (number) return null;
  const form = forms[0]!;
  if (SAME_SOUND.some((words) => words.includes(form) && words.includes(sound))) return 0;
  const [short, long] = form.length < sound.length ? [form, sound] : [sound, form];
  if (short.length < LETTERS_TO_COMPARE || short.length / long.length < ALIKE) return null;
  // Endings are easily missed and change little, as in "work" and "worked".
  const onlyEnding = long.startsWith(short) && /^(s|es|d|ed)$/.test(long.slice(short.length));
  if (ordinary && !onlyEnding) return null;
  const unlike = distance(form, sound) / long.length;
  return 1 - unlike < ALIKE ? null : unlike;
}

/** Shares the time between words, by their length. */
function spread(texts: string[], start: number, end: number): Word[] {
  const letters = texts.reduce((sum, text) => sum + text.length, 0);
  let at = start;
  return texts.map((text, i) => {
    const from = at;
    at = i === texts.length - 1 ? end : at + ((end - start) * text.length) / letters;
    return { text, start: from, end: at };
  });
}

/** How many letters have to change to get from one word to the other. */
function distance(a: string, b: string) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (const [i, letter] of [...a].entries()) {
    const next = [i + 1];
    for (let j = 0; j < b.length; j++)
      next.push(Math.min(row[j + 1]! + 1, next[j]! + 1, row[j]! + (letter === b[j] ? 0 : 1)));
    row = next;
  }
  return row[b.length]!;
}

/** Also "forty-five" and "$60". */
const hasNumber = (text: string) =>
  /\d/.test(text) ||
  text
    .toLowerCase()
    .split(/[^\p{L}]+/u)
    .some((part) => COUNTS.has(part));

let list: Set<string> | undefined;
/**
 * Whether this is made of English words, and not a name. The list has 275,000 with all their endings,
 * but not every new one, such as "unfollow".
 */
function isOrdinary(text: string): boolean {
  list ??= new Set(readFileSync(WORD_LIST, "utf8").split("\n"));
  const known = (word: string) =>
    word.length < LETTERS_TO_COMPARE ||
    list!.has(word) ||
    list!.has(word.replace(ENDING, "")) ||
    NAMED_DAYS.test(word);
  // Such as "skincare". Shorter halves would also be found in names.
  const joined = (word: string) =>
    Array.from({ length: Math.max(word.length - 7, 0) }, (_, i) => i + 4).some(
      (at) => list!.has(word.slice(0, at)) && known(word.slice(at)),
    );
  // Also "simple—millions", which has no space to part it.
  const parts =
    text
      .toLowerCase()
      .replaceAll("’", "'")
      .match(/[\p{L}']+/gu) ?? [];
  return parts.every((part) => {
    // Such as "shouldn't" and "they'll", while "Phoebe's" is as much a name as "Phoebe".
    if (/\p{L}'(t|d|m|ll|re|ve)$/u.test(part)) return true;
    const word = part.replace(/'s?$/, "").replaceAll("'", "");
    return known(word) || known(word.replace(PREFIX, "")) || joined(word);
  });
}

/** The letters of a word as it may be said, with several ways for a number: "$2" is "twodollars". */
function spokenForms(word: string): string[] {
  const plain = word
    .replaceAll(/(\d),(?=\d{3})/g, "$1")
    .replace(/^\W*&\W*$/, "and")
    .replace(/\$(\d[\d.]*)/, "$1 dollars")
    .replaceAll("%", " percent");
  const forms = [inWords(digitByDigit(plain), sayNumber)];
  if (/\d/.test(plain)) {
    forms.push(
      inWords(plain, sayNumber),
      inWords(plain, sayYear),
      forms[0]!.replaceAll("zero", "oh"),
      forms[0]!.replace(/^one(?=hundred|thousand)/, "a"),
    );
    if (/^\W*\$1\b(?!\.)/.test(word)) forms.push("onedollar");
  }
  return forms;
}

/** "1.25" as "one point two five". */
const digitByDigit = (text: string) =>
  text.replaceAll(/(?<=\d)\.(\d+)/g, (_, digits: string) => ` point ${[...digits].join(" ")}`);

const inWords = (text: string, say: (digits: string) => string) =>
  text
    .replaceAll(/(\d)\.(?=\d)/g, "$1 point ")
    .replaceAll(/\d+/g, say)
    .normalize("NFKD")
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}]/gu, "");

function sayNumber(digits: string): string {
  if (digits.length > MOST_DIGITS || /^0\d/.test(digits))
    return [...digits].map(sayNumber).join("");
  const number = Number(digits);
  if (number < 20) return SMALL[number]!;
  if (number < 100) return TENS[Math.floor(number / 10) - 2]! + (SMALL[number % 10 || NaN] ?? "");
  const [size, name] = LARGE.find(([size]) => number >= size)!;
  const rest = number % size;
  return (
    sayNumber(String(Math.floor(number / size))) + name + (rest ? sayNumber(String(rest)) : "")
  );
}

/** "2024" as "twenty twenty four" and "1905" as "nineteen oh five". */
function sayYear(digits: string): string {
  if (digits.length !== 4 || digits.endsWith("000")) return sayNumber(digits);
  const [first, last] = [digits.slice(0, 2), Number(digits.slice(2))];
  const end = last === 0 ? "hundred" : (last < 10 ? "oh" : "") + sayNumber(String(last));
  return sayNumber(first) + end;
}
