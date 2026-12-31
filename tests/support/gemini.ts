import { vi } from "vitest";

/** What Gemini sends back when it answers. */
export const answered = (content: unknown, finishReason = "STOP") => ({
  candidates: [
    {
      finishReason,
      content: {
        role: "model",
        parts: [{ text: typeof content === "string" ? content : JSON.stringify(content) }],
      },
    },
  ],
});

/** Answers every network call of the test with this, and keeps what was sent. */
export function stubGemini(body: object, status = 200) {
  const send = vi.fn<typeof fetch>(async () => Response.json(body, { status }));
  vi.stubGlobal("fetch", send);
  const sent = () => JSON.parse(String(send.mock.calls[0]![1]!.body));
  return { send, sent, prompt: (): string => sent().contents[0].parts[0].text };
}
