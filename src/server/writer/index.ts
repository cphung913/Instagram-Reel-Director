import Anthropic from "@anthropic-ai/sdk";
import { env } from "@/env";
import { claudeWriter } from "./claude";
import { fakeWriter } from "./fake";
import type { Writer } from "./types";

export type * from "./types";

export function writer(): Writer {
  const { FAKE_SERVICES, ANTHROPIC_API_KEY } = env();
  return FAKE_SERVICES === "all"
    ? fakeWriter
    : claudeWriter(new Anthropic({ apiKey: ANTHROPIC_API_KEY, timeout: 120_000, maxRetries: 1 }));
}
