import { env } from "@/env";
import { UserError } from "@/server/errors";
import { geminiClient } from "@/server/gemini";
import { geminiWriter } from "./gemini";
import type { Writer } from "./types";

export type * from "./types";

export function writer(): Writer {
  const { GEMINI_API_KEY, GEMINI_MODEL } = env();
  if (!GEMINI_API_KEY)
    throw new UserError(
      "Gemini isn't set up, so nothing can be written. Add GEMINI_API_KEY to the .env file and restart the app.",
    );
  return geminiWriter({
    client: geminiClient(GEMINI_API_KEY),
    model: GEMINI_MODEL,
    setting: "GEMINI_MODEL",
  });
}
