import { afterEach, beforeEach, expect, test, vi } from "vitest";

beforeEach(() => {
  vi.resetModules(); // The settings are read once and kept.
  vi.stubEnv("DATABASE_URL", "postgres://localhost/x");
  vi.stubEnv("APP_URL", "http://localhost:3000");
  vi.stubEnv("SESSION_SECRET", "s".repeat(32));
  vi.stubEnv("TOKEN_ENCRYPTION_KEY", "k".repeat(32));
});
afterEach(() => vi.unstubAllEnvs());

test.each(["true", "instagram"])(
  "with FAKE_SERVICES=%s and no key, Claude's work fails and names the key",
  async (setting) => {
    vi.stubEnv("FAKE_SERVICES", setting);
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    const { writer } = await import("@/server/writer");
    const { userMessage } = await import("@/server/errors");
    let shown = "";
    try {
      writer();
    } catch (error) {
      shown = userMessage(error);
    }
    expect(shown).toContain("ANTHROPIC_API_KEY");
  },
);
