import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { answered, stubGemini } from "../support/gemini";

beforeEach(() => {
  vi.resetModules(); // The settings are read once and kept.
  vi.stubEnv("DATABASE_URL", "postgres://localhost/x");
  vi.stubEnv("APP_URL", "http://localhost:3000");
  vi.stubEnv("SESSION_SECRET", "s".repeat(32));
  vi.stubEnv("TOKEN_ENCRYPTION_KEY", "k".repeat(32));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test.each(["true", "instagram"])(
  "with FAKE_SERVICES=%s and no key, Gemini's work fails and names the key",
  async (setting) => {
    vi.stubEnv("FAKE_SERVICES", setting);
    vi.stubEnv("GEMINI_API_KEY", "");
    const { writer } = await import("@/server/writer");
    const { userMessage } = await import("@/server/errors");
    let shown = "";
    try {
      writer();
    } catch (error) {
      shown = userMessage(error);
    }
    expect(shown).toContain("GEMINI_API_KEY");
  },
);

test.each([
  ["", "gemini-helium"],
  ["gemini-other", "gemini-other"],
])("with GEMINI_MODEL=%s, %s writes", async (setting, model) => {
  vi.stubEnv("FAKE_SERVICES", "true");
  vi.stubEnv("GEMINI_API_KEY", "test-key");
  vi.stubEnv("GEMINI_MODEL", setting);
  // Set in someone's shell for other work, this would change where the SDK sends calls.
  vi.stubEnv("GOOGLE_GENAI_USE_VERTEXAI", "true");
  const { send } = stubGemini(answered({ topics: "", audience: "", style: "" }));
  const { writer } = await import("@/server/writer");
  await writer().draftProfile([]);
  expect(send.mock.lastCall![0]).toBe(
    `https://generativelanguage.googleapis.com/v1/models/${model}:generateContent`,
  );
});
