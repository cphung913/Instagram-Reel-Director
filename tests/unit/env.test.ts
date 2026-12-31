import { expect, test } from "vitest";
import { missingSignInSettings, parseEnv, parseWorkerEnv } from "@/env";

const base = {
  DATABASE_URL: "postgres://localhost/x",
  APP_URL: "https://reels.example/",
  SESSION_SECRET: "s".repeat(32),
  TOKEN_ENCRYPTION_KEY: "k".repeat(32),
};
const live = {
  ...base,
  META_APP_ID: "1",
  META_APP_SECRET: "secret",
  META_LOGIN_CONFIG_ID: "2",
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
    /^Invalid environment:\n- ANTHROPIC_API_KEY is required unless FAKE_SERVICES=true$/,
  );
});

test("a local copy starts without Meta's settings and knows which are missing", () => {
  const env = parseEnv({ ...live, META_APP_SECRET: "", META_LOGIN_CONFIG_ID: undefined });
  expect(missingSignInSettings(env)).toEqual(["META_APP_SECRET", "META_LOGIN_CONFIG_ID"]);
  expect(missingSignInSettings(parseEnv(live))).toEqual([]);
  expect(() =>
    parseEnv({ ...live, META_APP_ID: "", RAILWAY_ENVIRONMENT_NAME: "production" }),
  ).toThrow("META_APP_ID is required to sign in");
});

test("an empty allow list lets nobody in", () => {
  expect(parseEnv(live).ALLOWED_INSTAGRAM_IDS).toEqual([]);
});

test("the fake sign-in can't be deployed", () => {
  expect(parseEnv({ ...base, FAKE_SERVICES: "true" }).FAKE_SERVICES).toBe("all");
  for (const FAKE_SERVICES of ["true", "instagram"])
    expect(() =>
      parseEnv({ ...live, FAKE_SERVICES, RAILWAY_ENVIRONMENT_NAME: "production" }),
    ).toThrow("cannot be used on a deployed environment");
});

test("the real Claude works with the fake sign-in, and needs only its own key", () => {
  const FAKE_SERVICES = "instagram";
  expect(parseEnv({ ...base, FAKE_SERVICES, ANTHROPIC_API_KEY: "key" }).FAKE_SERVICES).toBe(
    "instagram",
  );
  expect(() => parseEnv({ ...base, FAKE_SERVICES })).toThrow(
    /^Invalid environment:\n- ANTHROPIC_API_KEY is required with FAKE_SERVICES=instagram$/,
  );
});

test("a deployed app needs a complete bucket", () => {
  const deployed = { ...live, RAILWAY_ENVIRONMENT_NAME: "production" };
  expect(() => parseEnv(deployed)).toThrow("BUCKET is required on Railway");
  expect(() => parseEnv({ ...deployed, BUCKET: "b" })).toThrow(/ENDPOINT.*\n.*ACCESS_KEY_ID/);
  const keys = { ENDPOINT: "https://s3.example", ACCESS_KEY_ID: "i", SECRET_ACCESS_KEY: "s" };
  expect(parseEnv({ ...deployed, ...keys, BUCKET: "b" }).BUCKET).toBe("b");
});

test("a deployed app needs https and its own secrets", () => {
  const deployed = { ...live, RAILWAY_ENVIRONMENT_NAME: "production" };
  expect(() => parseEnv({ ...deployed, APP_URL: "http://reels.example" })).toThrow("https");
  const example = "local-only-secret-value-change-me";
  for (const key of ["SESSION_SECRET", "TOKEN_ENCRYPTION_KEY"])
    expect(() => parseEnv({ ...deployed, [key]: example })).toThrow(`${key} is still the example`);
});

test("the worker needs only its files and database", () => {
  const { DATABASE_URL } = base;
  expect(parseWorkerEnv({ DATABASE_URL }).STORAGE_DIR).toBe(".data/storage");
  const deployed = { DATABASE_URL, RAILWAY_ENVIRONMENT_NAME: "production" };
  expect(() => parseWorkerEnv(deployed)).toThrow("BUCKET is required on Railway");
  expect(parseWorkerEnv({ ...live, DATABASE_URL })).not.toHaveProperty("SESSION_SECRET");
});
