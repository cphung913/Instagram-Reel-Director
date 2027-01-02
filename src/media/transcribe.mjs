// Writes the words said in a sound file, with their times, as JSON. A program of its own, started by
// hear.ts: the model keeps its thread busy and its memory for good, and can be stopped this way.
import sherpa from "sherpa-onnx-node";

const [, , model, file] = process.argv;
const RATE = 16_000;
/** Memory grows steeply with length: 5 minutes at once take 3 GB, 30 seconds well under 1. */
const LONGEST = 30 * RATE;
const SHORTEST = 15 * RATE;
/** The model works in steps of 0.08 seconds and says only when a piece of a word starts. */
const PIECE = 0.16;

const recognizer = new sherpa.OfflineRecognizer({
  featConfig: { sampleRate: RATE, featureDim: 80 },
  modelConfig: {
    nemoCtc: { model: `${model}/model.int8.onnx` },
    tokens: `${model}/tokens.txt`,
    numThreads: 2,
    provider: "cpu",
  },
});
const { samples } = sherpa.readWave(file);

/** The quietest moment of a stretch, which is where a cut hurts no word. */
function quietest(from, to) {
  const window = RATE / 5;
  let best = { at: to, level: Infinity };
  for (let at = from; at + window <= to; at += window / 4) {
    let level = 0;
    for (let i = at; i < at + window; i++) level += samples[i] ** 2;
    if (level < best.level) best = { at: at + window / 2, level };
  }
  return best.at;
}

const words = [];
for (let start = 0; start < samples.length;) {
  const end =
    samples.length - start <= LONGEST
      ? samples.length
      : quietest(start + SHORTEST, start + LONGEST);
  const stream = recognizer.createStream();
  stream.acceptWaveform({ sampleRate: RATE, samples: samples.slice(start, end) });
  recognizer.decode(stream);
  const { tokens, timestamps } = recognizer.getResult(stream);
  tokens.forEach((token, i) => {
    const at = start / RATE + timestamps[i];
    const last = words.at(-1);
    // A piece with a space in front starts a word.
    if (i === 0 || token.startsWith(" "))
      words.push({ text: token.trim(), start: at, end: at + PIECE });
    else {
      last.text += token;
      // Punctuation takes no time.
      if (/[\p{L}\p{N}]/u.test(token)) last.end = at + PIECE;
    }
  });
  start = end;
}
for (const [i, word] of words.entries())
  word.end = Math.min(word.end, words[i + 1]?.start ?? samples.length / RATE);
process.stdout.write(JSON.stringify(words.filter((word) => word.text)));
