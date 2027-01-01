import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { z } from "zod";
import { askGemini, geminiClient } from "@/server/gemini";
import { answered, stubGemini } from "../support/gemini";

const schema = z.object({ topics: z.string().describe("A short list") });
const question = { system: "Be brief", parts: [{ text: "Hello" }], schema };
const gemini = {
  client: geminiClient("test-key"),
  model: "gemini-test",
  setting: "GEMINI_MODEL",
} as const;
const ask = () => askGemini(gemini, question);

let log: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  log = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const failed = (code: number, status: string, message = "", details: object[] = []) => ({
  error: { code, status, message, details },
});
const quota = (quotaId: string) => [
  { "@type": "type.googleapis.com/google.rpc.QuotaFailure", violations: [{ quotaId }] },
];

test("asks the chosen model for an answer in the wanted shape", async () => {
  const { send, sent } = stubGemini(answered({ topics: "chess" }));
  expect(await ask()).toEqual({ topics: "chess" });

  const [address, request] = send.mock.calls[0]!;
  expect(String(address)).toMatch(/\/models\/gemini-test:generateContent$/);
  expect(new Headers(request!.headers).get("x-goog-api-key")).toBe("test-key");
  expect(sent().contents[0].parts).toEqual([{ text: "Hello" }]);
  expect(sent().systemInstruction.parts[0].text).toBe("Be brief");
  expect(sent().generationConfig).toMatchObject({
    responseMimeType: "application/json",
    responseJsonSchema: { properties: { topics: { description: "A short list" } } },
  });
});

test.each([
  ["a declined answer", 200, answered("", "SAFETY"), "declined"],
  ["a declined question", 200, { promptFeedback: { blockReason: "OTHER" } }, "declined"],
  ["a cut-off answer", 200, answered({ topics: "che" }, "MAX_TOKENS"), "couldn't be used"],
  ["an answer of the wrong shape", 200, answered({ topics: 1 }), "couldn't be used"],
  ["an empty answer", 200, {}, "couldn't be used"],
  [
    "a wrong key",
    400,
    failed(400, "INVALID_ARGUMENT", "API key not valid.", [{ reason: "API_KEY_INVALID" }]),
    "Correct GEMINI_API_KEY",
  ],
  ["a refused key", 401, failed(401, "UNAUTHENTICATED"), "Correct GEMINI_API_KEY"],
  ["a blocked key", 403, failed(403, "PERMISSION_DENIED"), "Correct GEMINI_API_KEY"],
  [
    "an unknown model",
    404,
    failed(404, "NOT_FOUND", "models/gemini-test is not found"),
    "(404): models/gemini-test is not found",
  ],
  [
    "a used-up day",
    429,
    failed(
      429,
      "RESOURCE_EXHAUSTED",
      "limit: 20",
      quota("GenerateRequestsPerDayPerProjectPerModel-FreeTier"),
    ),
    "Today's Gemini limit for gemini-test is used up",
  ],
  [
    "a used-up minute",
    429,
    failed(
      429,
      "RESOURCE_EXHAUSTED",
      "limit: 5",
      quota("GenerateRequestsPerMinutePerProjectPerModel-FreeTier"),
    ),
    "Wait a minute",
  ],
  [
    "a model that isn't free",
    429,
    failed(
      429,
      "RESOURCE_EXHAUSTED",
      "limit: 0, model: gemini-test",
      quota("GenerateRequestsPerDayPerProjectPerModel-FreeTier"),
    ),
    "can't use gemini-test for free",
  ],
  ["another limit", 429, failed(429, "RESOURCE_EXHAUSTED"), "A Gemini limit is reached"],
])("%s is reported, and asked only once", async (_name, status, body, expected) => {
  const { send } = stubGemini(body, status);
  await expect(ask()).rejects.toThrow(expected);
  expect(send).toHaveBeenCalledOnce();
});

test("an overloaded Gemini is asked once more, then reported", async () => {
  vi.useFakeTimers();
  const { send } = stubGemini(failed(503, "UNAVAILABLE", "High demand"), 503);
  const shown = expect(ask()).rejects.toThrow("Gemini didn't answer");
  await vi.runAllTimersAsync();
  await shown;
  expect(send).toHaveBeenCalledTimes(2);
});

test("a slow answer is waited for instead of asked for twice", async () => {
  vi.useFakeTimers();
  const send = vi.fn(
    (_address: string, { signal }: RequestInit) =>
      new Promise<Response>((resolve, reject) => {
        setTimeout(() => resolve(Response.json(answered({ topics: "chess" }))), 200_000);
        signal!.addEventListener("abort", () => reject(signal!.reason as Error));
      }),
  );
  vi.stubGlobal("fetch", send);
  const answer = ask().catch((error: unknown) => error);
  await vi.runAllTimersAsync();
  expect(await answer).toEqual({ topics: "chess" });
  expect(send).toHaveBeenCalledOnce();
});

// Passes before: only how it gets its client changed.
test("no connection and no answer in time are reported", async () => {
  vi.stubGlobal("fetch", () => Promise.reject(new TypeError("fetch failed")));
  await expect(ask()).rejects.toThrow("Gemini didn't answer");

  vi.stubGlobal(
    "fetch",
    (_address: string, { signal }: RequestInit) =>
      new Promise((_resolve, reject) =>
        signal!.addEventListener("abort", () => reject(signal!.reason as Error)),
      ),
  );
  await expect(askGemini(gemini, question, 50)).rejects.toThrow("Gemini didn't answer");
});

test("neither the key nor private text reaches the logs or the message", async () => {
  stubGemini(
    failed(403, "PERMISSION_DENIED", "Consumer 'api_key:test-key' has been suspended."),
    403,
  );
  await expect(ask()).rejects.toThrow(/^(?!.*test-key)/);
  stubGemini(answered("Private words"));
  await expect(ask()).rejects.toThrow("couldn't be used");
  const logged = log.mock.calls.flat().join(" ");
  expect(logged).toContain("403 PERMISSION_DENIED");
  expect(logged).toContain("Not JSON");
  expect(logged).not.toMatch(/test-key|Private/);
});
