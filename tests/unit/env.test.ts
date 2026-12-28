import { expect, test } from "vitest";
import { parseEnv } from "@/env";

const base = {
  DATABASE_URL: "postgres://localhost/x",
  APP_URL: "https://reels.example/",
  SESSION_SECRET: "s".repeat(32),
  TOKEN_ENCRYPTION_KEY: "k".repeat(32),
};
const live = {
  ...base,
  INSTAGRAM_APP_ID: "1",
  INSTAGRAM_APP_SECRET: "secret",
  ANTHROPIC_API_KEY: "key",
};

test("reads a live setup", () => {
  const env = parseEnv({ ...live, ALLOWED_INSTAGRAM_IDS: "12, 34," });
  expect(env.APP_URL).toBe("https://reels.example");
  expect(env.ALLOWED_INSTAGRAM_IDS).toEqual(["12", "34"]);
  expect(env.FAKE_SERVICES).toBe(false);
});

test("names what is missing", () => {
  expect(() => parseEnv(base)).toThrow(
    /INSTAGRAM_APP_ID.*\n.*INSTAGRAM_APP_SECRET.*\n.*ANTHROPIC_API_KEY/,
  );
});

test("an empty allow list lets nobody in", () => {
  expect(parseEnv(live).ALLOWED_INSTAGRAM_IDS).toEqual([]);
});

test("the fake sign-in can't be deployed", () => {
  expect(parseEnv({ ...base, FAKE_SERVICES: "true" }).FAKE_SERVICES).toBe(true);
  expect(() =>
    parseEnv({ ...base, FAKE_SERVICES: "true", RAILWAY_ENVIRONMENT_NAME: "production" }),
  ).toThrow("cannot be used on a deployed environment");
});

test("a deployed app needs https and its own secrets", () => {
  const deployed = { ...live, RAILWAY_ENVIRONMENT_NAME: "production" };
  expect(() => parseEnv({ ...deployed, APP_URL: "http://reels.example" })).toThrow("https");
  const example = "local-only-secret-value-change-me";
  for (const key of ["SESSION_SECRET", "TOKEN_ENCRYPTION_KEY"])
    expect(() => parseEnv({ ...deployed, [key]: example })).toThrow(`${key} is still the example`);
});
