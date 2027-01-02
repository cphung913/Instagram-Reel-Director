import { existsSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { UserError } from "@/server/errors";
import type { Word } from "./correct-words";
import { run, upload } from "./run";

/** Finds out which words are said in a take, and when. `folder` is for temporary files. */
export type Hear = (file: string, folder: string) => Promise<Word[]>;

export const hasSpeechModel = (model: string) =>
  ["model.int8.onnx", "tokens.txt"].every((file) => existsSync(path.join(model, file)));

const answer = z.array(z.object({ text: z.string(), start: z.number(), end: z.number() }));

/** Hears with the speech model in that folder, on this computer. */
export const hearWith =
  (model: string): Hear =>
  async (file, folder) => {
    if (!hasSpeechModel(model))
      throw new UserError(
        "Captions need a speech model, which the worker doesn't have. Run pnpm speech-model and try again, or build the reel without captions.",
      );
    const sound = path.join(folder, "speech.wav");
    await run("ffmpeg", [
      ...["-y", "-nostats", "-loglevel", "error", ...upload(file), "-map", "0:a:0"],
      ...["-af", "aresample=16000:async=1:first_pts=0", "-ac", "1", "-c:a", "pcm_s16le", sound],
    ]);
    const { stdout } = await run("node", ["src/media/transcribe.mjs", model, sound]);
    return answer.parse(JSON.parse(stdout));
  };
