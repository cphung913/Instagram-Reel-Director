import { beforeEach, expect, test, vi } from "vitest";
import { testDatabaseUrl } from "../support/database";

const settings = {
  DATABASE_URL: testDatabaseUrl,
  APP_URL: "http://localhost:3000",
  SESSION_SECRET: "s".repeat(32),
  TOKEN_ENCRYPTION_KEY: "k".repeat(32),
  FAKE_SERVICES: "true",
};

// Settings and the connection are kept once made, so each check starts afresh.
async function health(changes: Record<string, string> = {}) {
  vi.resetModules();
  delete (globalThis as { __reelDb?: unknown }).__reelDb;
  for (const [name, value] of Object.entries({ ...settings, ...changes })) vi.stubEnv(name, value);
  const { GET } = await import("@/app/api/health/route");
  return GET();
}

beforeEach(() => {
  vi.unstubAllEnvs();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

test("a working copy names its commit", async () => {
  const response = await health({ RAILWAY_GIT_COMMIT_SHA: "abc" });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ status: "ok", version: "abc" });
});

test.each([
  ["an unreachable database", { DATABASE_URL: "postgres://nobody@127.0.0.1:1/none" }],
  ["a missing setting", { SESSION_SECRET: "" }],
])("%s keeps a new version from going live, and gives no details", async (_name, changes) => {
  const response = await health(changes);
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ status: "unavailable" });
});
