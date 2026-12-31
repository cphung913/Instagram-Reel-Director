import { afterEach, beforeEach, expect, test, vi } from "vitest";

beforeEach(() => {
  vi.resetModules(); // The settings are read once and kept.
  vi.stubEnv("DATABASE_URL", "postgres://localhost/x");
  vi.stubEnv("APP_URL", "http://localhost:3000");
  vi.stubEnv("SESSION_SECRET", "s".repeat(32));
  vi.stubEnv("TOKEN_ENCRYPTION_KEY", "k".repeat(32));
});
afterEach(() => vi.unstubAllEnvs());

test.each(["", "true", "instagram"])(
  "nothing stands in for a missing key when FAKE_SERVICES is '%s'",
  async (setting) => {
    vi.stubEnv("FAKE_SERVICES", setting);
    for (const key of ["ANTHROPIC_API_KEY", "META_APP_ID", "META_APP_SECRET"]) vi.stubEnv(key, "");
    vi.stubEnv("META_LOGIN_CONFIG_ID", "1");
    const { env, missingSignInSettings } = await import("@/env");
    const { instagram } = await import("@/server/instagram");
    const { writer } = await import("@/server/writer");
    expect(writer).toThrow("ANTHROPIC_API_KEY");
    expect(missingSignInSettings(env())).toEqual(["META_APP_ID", "META_APP_SECRET"]);
    expect(new URL(instagram().authorizeUrl("x", { popup: false })).hostname).toBe(
      "www.facebook.com",
    );
  },
);
