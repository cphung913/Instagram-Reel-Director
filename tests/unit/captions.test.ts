import { expect, test } from "vitest";
import { captionFile, phrases } from "@/media/captions";
import { correctWords, type Word } from "@/media/correct-words";

/** Words as the speech model hears them, half a second apart unless a pause is given. */
function heard(text: string, pauses: Record<number, number> = {}): Word[] {
  let at = 0;
  return text.split(" ").map((word, i) => {
    at += pauses[i] ?? 0;
    const start = at;
    at += 0.5;
    return { text: word, start, end: start + 0.4 };
  });
}
const said = (words: Word[]) => words.map((word) => word.text).join(" ");

test.each([
  [
    "a misheard name",
    "I asked Phebe about it",
    "I asked Phoebe about it.",
    "I asked Phoebe about it.",
  ],
  [
    "a name heard as two words",
    "I use an tropic daily",
    "I use Anthropic daily",
    "I use Anthropic daily",
  ],
  ["a word split in two", "my low key trick", "My low-key trick!", "My low-key trick!"],
  ["two words heard as one", "I have alot left", "I have a lot left", "I have a lot left"],
  [
    "small and large numbers",
    "three tips for two thousand dollars",
    "3 tips for $2,000",
    "3 tips for $2,000",
  ],
  ["a year", "back in twenty twenty four", "Back in 2024,", "Back in 2024,"],
  ["a percentage", "ten percent off", "10% off", "10% off"],
  ["numbers the model writes itself", "3 tips", "Three tips", "Three tips"],
  ["a hundred said with an a", "a hundred days", "100 days", "100 days"],
  ["a decimal", "one point five hours", "1.5 hours", "1.5 hours"],
  ["a decimal with a zero", "one point oh five percent", "1.05%", "1.05%"],
  ["a longer decimal", "one point two five", "1.25", "1.25"],
  ["a time", "at five oh five", "At 5:05", "At 5:05"],
  ["an and sign", "salt and pepper", "Salt & pepper", "Salt & pepper"],
])("the script corrects %s", (_, model, script, expected) => {
  expect(said(correctWords(heard(model), script))).toBe(expected);
});

test.each([
  ["words that were left out", "stop planners", "Stop buying planners.", "Stop planners."],
  [
    "words that were added",
    "stop really buying planners",
    "Stop buying planners.",
    "Stop really buying planners.",
  ],
  [
    "a small word before a long one",
    "I understanding it",
    "Understanding it",
    "I Understanding it",
  ],
  ["another number", "five tips", "3 tips", "five tips"],
  ["a number that sounds alike", "seven tips", "Eleven tips", "seven tips"],
  ["an amount that sounds alike", "sixty dollars", "$16", "sixty dollars"],
  ["a number with a hyphen", "forty nine minutes", "forty-five minutes", "forty nine minutes"],
  ["digits where the script has words", "49 minutes", "forty-five minutes", "49 minutes"],
  ["an amount in digits", "$60", "sixteen dollars", "$60"],
  ["a large amount", "$50,000", "fifteen thousand dollars", "$50,000"],
  ["a percentage in digits", "90%", "nineteen percent", "90%"],
  ["a plural number", "billions of people", "Millions of people", "billions of people"],
  ["a word built on a number", "a billionaire", "A millionaire", "A billionaire"],
  ["the end of a longer number", "twenty one dollars", "$1", "twenty one dollars"],
  ["the start of a longer number", "twenty one tips", "20 tips", "twenty one tips"],
  ["a date", "the sixteenth of May", "The fifteenth of May", "The sixteenth of May"],
  ["a rank", "my seventh try", "My eleventh try", "My seventh try"],
  ["another decimal", "one point five percent", "1.05%", "one point five percent"],
  ["a number without its zeros", "agent seven", "Agent 007", "Agent seven"],
  ["a short word that changes the meaning", "you can go", "You can't go", "You can go"],
  ["something else entirely", "buy milk tomorrow", "Stop using timers", "buy milk tomorrow"],
])("what was said wins over the script with %s", (_, model, script, expected) => {
  expect(said(correctWords(heard(model), script))).toBe(expected);
});

test("hesitations are left out, unless the script has them", () => {
  expect(said(correctWords(heard("um, I uh tried it"), "I tried it"))).toBe("I tried it");
  expect(said(correctWords(heard("uh no"), "Uh, no."))).toBe("Uh, no.");
});

test("signs and emoji in the script don't show", () => {
  expect(said(correctWords(heard("stop it now"), "Stop it 🔥 – now👍🏽🇺🇸"))).toBe("Stop it now");
});

test("a number too long to say doesn't stop the captions", () => {
  expect(said(correctWords(heard("call now"), `Call ${"1".repeat(400)} now`))).toBe("Call now");
});

test("corrected words keep the time they were said at", () => {
  const [, , name, daily] = correctWords(heard("I use an tropic daily"), "I use Anthropic daily");
  expect(name).toEqual({ text: "Anthropic", start: 1, end: 1.9 });
  expect(daily!.start).toBe(2);
  const [a, lot] = correctWords(heard("alot"), "a lot");
  expect(a!.start).toBe(0);
  expect(a!.end).toBeCloseTo(lot!.start);
  expect(lot!.end).toBeCloseTo(0.4);
});

const shown = (words: Word[], from = 0, to = 100) =>
  phrases(words, from, to).map((phrase) => phrase.text);

test("phrases are short and end with a sentence or a pause", () => {
  expect(shown(heard("Stop. I tried seven planners and one of them worked"))).toEqual([
    "Stop.",
    "I tried seven",
    "planners and one of",
    "them worked",
  ]);
  expect(shown(heard("wait for it", { 2: 1 }))).toEqual(["wait for", "it"]);
});

test("a phrase stays until the next one, but not through a pause or past the take", () => {
  const all = phrases(heard("One. Two. Three.", { 2: 3 }), 0, 5.2);
  expect(all[0]!.end).toBe(all[1]!.start);
  expect(all[1]!.end).toBeLessThan(2);
  expect(all[2]!.end).toBeLessThanOrEqual(5.2);
});

test("times count from where the take is cut, and words outside it don't show", () => {
  const cut = phrases(heard("One. Two. Three."), 0.5, 1);
  expect(cut).toMatchObject([{ text: "Two.", start: 0 }]);
  expect(cut[0]!.end).toBeLessThanOrEqual(0.5);
});

test("the file for ffmpeg has one line for each phrase, at hundredths of a second", () => {
  const file = captionFile([
    { text: "Stop.", start: 0.256, end: 1 },
    { text: "Go", start: 61, end: 3725.5 },
  ]);
  const lines = file.split("\n").filter((line) => line.startsWith("Dialogue:"));
  expect(lines[0]).toContain("0:00:00.26,0:00:01.00,");
  expect(lines[1]).toContain("0:01:01.00,1:02:05.50,");
  expect(lines[0]!.endsWith("Stop.")).toBe(true);
});

test("text can't change how captions look", () => {
  const file = captionFile([{ text: "{\\fs900} big \\N word\n[Fonts]", start: 0, end: 1 }]);
  const line = file.split("\n").find((text) => text.startsWith("Dialogue:"))!;
  expect(line).not.toMatch(/[{}\\]/);
  expect(file).not.toMatch(/^\[Fonts\]/m);
});

test("a very long word is made smaller, so it fits on the screen", () => {
  const file = captionFile([{ text: "Donaudampfschifffahrtsgesellschaft", start: 0, end: 1 }]);
  expect(Number(file.match(/\{\\fs(\d+)\}/)![1])).toBeLessThan(60);
});
