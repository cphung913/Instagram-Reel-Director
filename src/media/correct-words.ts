/** A word and when it was said, in seconds. */
export type Word = { text: string; start: number; end: number };

/** How alike two spellings must be to count as the same word, from 0 to 1. */
const ALIKE = 0.6;
/** Shorter words differ too easily: "can" and "can't" are not the same. */
const LETTERS_TO_COMPARE = 4;
/** One word can be heard as several, such as "2024" as "twenty twenty four". */
const MOST_HEARD = 6;
/** And several as one, such as "a lot" as "alot". */
const MOST_WRITTEN = 3;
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
const NUMBERS = new Set([...SMALL, ...TENS, ...LARGE.map(([, name]) => name)]);

/**
 * Gives the words that were heard the script's spelling. What was said wins: words that were left out
 * don't come back, and added ones stay.
 */
export function correctWords(heard: Word[], script: string): Word[] {
  const written = script.split(/\s+/).flatMap((word) => {
    const text = word.replaceAll(/\p{Extended_Pictographic}|\u{FE0F}|\u{200D}/gu, "");
    const spoken = spokenForms(text);
    return spoken[0] ? [{ text, spoken }] : [];
  });
  const said = heard.map((word) => ({ ...word, letters: spokenForms(word.text)[0]! }));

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
        const spoken = written.slice(i - a, i).map((word) => word.spoken);
        const forms = a === 1 ? spoken[0]! : [spoken.map((ways) => ways[0]!).join("")];
        const longest = Math.max(...forms.map((form) => form.length)) / ALIKE;
        let sound = "";
        for (let b = 1; b <= Math.min(j, a === 1 ? MOST_HEARD : 1); b++) {
          const { letters } = said[j - b]!;
          sound = letters + sound;
          if (sound.length > longest) break;
          const cost = difference(forms, sound);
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
function difference(forms: string[], sound: string): number | null {
  if (forms.includes(sound)) return 0;
  const form = forms[0]!;
  // A number is either right or another number.
  if (forms.length > 1 || NUMBERS.has(form) || NUMBERS.has(sound)) return null;
  const short = Math.min(form.length, sound.length);
  const long = Math.max(form.length, sound.length);
  if (short < LETTERS_TO_COMPARE || short / long < ALIKE) return null;
  const unlike = distance(form, sound) / long;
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

/** The letters of a word as it may be said, with several ways for a number: "$2" is "twodollars". */
function spokenForms(word: string): string[] {
  const plain = word
    .replaceAll(/(\d),(?=\d{3})/g, "$1")
    .replace(/^\W*&\W*$/, "and")
    .replace(/\$(\d[\d.]*)/, "$1 dollars")
    .replace("%", " percent");
  const forms = [inWords(plain, sayNumber)];
  if (/\d/.test(plain)) {
    forms.push(inWords(plain, sayYear), forms[0]!.replace(/^one(?=hundred|thousand)/, "a"));
    if (/^\W*\$1\b(?!\.)/.test(word)) forms.push("onedollar");
  }
  return forms;
}

const inWords = (text: string, say: (digits: string) => string) =>
  text
    .replaceAll(/(\d)\.(?=\d)/g, "$1 point ")
    .replaceAll(/\d+/g, say)
    .normalize("NFKD")
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}]/gu, "");

function sayNumber(digits: string): string {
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
