import Anthropic from "@anthropic-ai/sdk";
import { env } from "@/env";
import { UserError } from "@/server/errors";
import { claudeWriter } from "./claude";
import type { Writer } from "./types";

export type * from "./types";

export function writer(): Writer {
  const apiKey = env().ANTHROPIC_API_KEY;
  if (!apiKey)
    throw new UserError(
      "Claude isn't set up, so nothing can be written. Add ANTHROPIC_API_KEY to the .env file and restart the app.",
    );
  return claudeWriter(new Anthropic({ apiKey, timeout: 120_000, maxRetries: 1 }));
}
