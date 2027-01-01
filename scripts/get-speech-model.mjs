// Downloads the model that hears what is said in a take, for captions. Nothing is sent anywhere
// when it is used. Also runs while the Docker image is built, before anything else is installed.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

// Parakeet TDT-CTC 110M by NVIDIA, CC BY 4.0, https://huggingface.co/nvidia/parakeet-tdt_ctc-110m,
// converted by the sherpa-onnx project. src/media/transcribe.mjs is written for it.
const NAME = "sherpa-onnx-nemo-parakeet_tdt_ctc_110m-en-36000-int8";
const ADDRESS = `https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/${NAME}.tar.bz2`;
const SHA256 = "17f945007b52ccd8b7200ffc7c5652e9e8e961dfdf479cefcabd06cf5703630b";
const FILES = ["model.int8.onnx", "tokens.txt"];
const TARGET = path.resolve(process.env.SPEECH_MODEL_DIR || "models/speech");

if (FILES.every((file) => existsSync(path.join(TARGET, file)))) {
  console.log("The speech model is already here.");
  process.exit();
}
console.log("Downloading the speech model (100 MB).");
const response = await fetch(ADDRESS);
if (!response.ok) throw new Error(`The download failed with status ${response.status}. Try again.`);
const archive = Buffer.from(await response.arrayBuffer());
const found = createHash("sha256").update(archive).digest("hex");
if (found !== SHA256) throw new Error(`The download isn't the expected file (${found}).`);

// Put in place only once complete, so an interrupted try doesn't look finished.
mkdirSync(path.dirname(TARGET), { recursive: true });
const work = mkdtempSync(`${TARGET}-`);
try {
  const file = path.join(work, "model.tar.bz2");
  writeFileSync(file, archive);
  execFileSync("tar", ["-xjf", file, "-C", work], { stdio: "inherit" });
  rmSync(TARGET, { recursive: true, force: true });
  renameSync(path.join(work, NAME), TARGET);
} finally {
  rmSync(work, { recursive: true, force: true });
}
console.log("The speech model is ready.");
