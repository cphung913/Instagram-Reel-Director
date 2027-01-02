import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { build } from "@/media/build";
import { hearWith } from "@/media/hear";
import { convert } from "@/media/convert";
import { measure } from "@/media/measure";
import { run } from "@/media/run";

// Run by CI inside the production image, the only place in the tests with the real speech model. A
// computer's voice speaks, and its words must be heard and show on the picture.

const folder = await mkdtemp(path.join(tmpdir(), "captions-"));
const at = (name: string) => path.join(folder, name);
await run("ffmpeg", [
  ...["-f", "lavfi", "-i", "color=black:size=720x1280:rate=30"],
  ...["-f", "lavfi", "-i", "flite=text='I tried seven of them, and only one worked.':voice=slt"],
  ...["-shortest", "-c:v", "libx264", at("original.mp4")],
]);
const measured = await measure(at("original.mp4"));
await convert(at("original.mp4"), at("take.mp4"), measured);

const hear = hearWith("models/speech");
const heard = (await hear(at("take.mp4"), folder)).map((word) => word.text).join(" ");
console.log(`Heard: ${heard}`);
if (!/seven of them.*worked/i.test(heard)) throw new Error("The words weren't heard");

const take = { file: at("take.mp4"), seconds: measured.seconds, words: "I tried 7 of them." };
await build([take], folder, at("reel.mp4"), hear);
const { stdout } = await run("ffmpeg", [
  ...["-loglevel", "error", "-ss", "1", "-i", at("reel.mp4"), "-frames:v", "1", "-vf"],
  ...["signalstats,metadata=print:key=lavfi.signalstats.YMAX:file=-", "-f", "null", "-"],
]);
if (Number(stdout.match(/YMAX=(\d+)/)?.[1]) < 200) throw new Error("No captions on the picture");
console.log("Captions work");
