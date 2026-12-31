import { afterEach, beforeEach, expect, test, vi } from "vitest";

beforeEach(() => {
  vi.resetModules(); // The settings are read once and kept.
  vi.stubEnv("DATABASE_URL", "postgres://localhost/x");
  vi.stubEnv("APP_URL", "http://localhost:3000");
  vi.stubEnv("SESSION_SECRET", "s".repeat(32));
  vi.stubEnv("TOKEN_ENCRYPTION_KEY", "k".repeat(32));
  vi.stubEnv("ANTHROPIC_API_KEY", "key");
});
afterEach(() => vi.unstubAllEnvs());

test.each([
  { setting: "true", fakeClaude: true },
  { setting: "instagram", fakeClaude: false },
])("FAKE_SERVICES=$setting picks the right stand-ins", async ({ setting, fakeClaude }) => {
  vi.stubEnv("FAKE_SERVICES", setting);
  const { instagram } = await import("@/server/instagram");
  const { writer } = await import("@/server/writer");
  const { fakeWriter } = await import("@/server/writer/fake");
  expect(instagram().authorizeUrl("x", { popup: true })).toMatch(/^http:\/\/localhost:3000\//);
  expect(writer() === fakeWriter).toBe(fakeClaude);
});
