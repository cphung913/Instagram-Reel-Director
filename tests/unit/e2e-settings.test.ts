import { readFileSync } from "node:fs";
import { afterEach, expect, test, vi } from "vitest";

// The website and the worker read .env for any setting they aren't given, and that file belongs to
// the real app.
const example = Object.fromEntries(
  [...readFileSync(".env.example", "utf8").matchAll(/^([A-Z_]+)=(.*)$/gm)].map(
    ([, name, value]) => [name!, value!],
  ),
);

/** The settings of each program that the browser tests start. */
async function programs() {
  vi.resetModules();
  const { default: config } = await import("../../playwright.config");
  return [config.webServer!].flat().map((server) => server.env!);
}
afterEach(() => vi.unstubAllEnvs());

test("browser tests never use the real app's database", async () => {
  vi.stubEnv("E2E_DATABASE_URL", undefined);
  for (const env of await programs()) expect(env.DATABASE_URL).not.toBe(example.DATABASE_URL);
  vi.stubEnv("E2E_DATABASE_URL", example.DATABASE_URL);
  await expect(programs()).rejects.toThrow("must end in _e2e");
});

test("browser tests set or empty every setting, so none comes from the real app's .env", async () => {
  for (const env of await programs())
    expect(Object.keys(env)).toEqual(expect.arrayContaining(Object.keys(example)));
});
