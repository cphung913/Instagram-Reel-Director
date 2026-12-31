import type { WorkerEnv } from "@/env";
import { UserError } from "@/server/errors";
import { geminiClient } from "@/server/gemini";
import { geminiCritic } from "./gemini";
import type { Critic } from "./types";

/** Without a key the worker still prepares takes, and each one says why it has no feedback. */
export function openCritic({
  GEMINI_API_KEY,
  GEMINI_CRITIQUE_MODEL,
}: Pick<WorkerEnv, "GEMINI_API_KEY" | "GEMINI_CRITIQUE_MODEL">): Critic {
  if (!GEMINI_API_KEY)
    return {
      watch: () =>
        Promise.reject(
          new UserError(
            "Gemini isn't set up. Add GEMINI_API_KEY to the .env file and restart the worker.",
          ),
        ),
    };
  return geminiCritic({
    client: geminiClient(GEMINI_API_KEY),
    model: GEMINI_CRITIQUE_MODEL,
    setting: "GEMINI_CRITIQUE_MODEL",
  });
}
