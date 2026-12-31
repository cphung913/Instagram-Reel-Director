// Passes before: nothing covered the front page and sign-in route without Meta's settings.
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/server/session", () => ({ currentUser: async () => null }));

beforeEach(() => {
  vi.resetModules(); // The settings are read once and kept.
  vi.stubEnv("DATABASE_URL", "postgres://localhost/x");
  vi.stubEnv("APP_URL", "http://localhost:3000");
  vi.stubEnv("SESSION_SECRET", "s".repeat(32));
  vi.stubEnv("TOKEN_ENCRYPTION_KEY", "k".repeat(32));
  vi.stubEnv("META_APP_ID", "1");
  vi.stubEnv("META_APP_SECRET", "");
  vi.stubEnv("META_LOGIN_CONFIG_ID", "");
});
afterEach(() => vi.unstubAllEnvs());

async function frontPage() {
  const { default: Home } = await import("@/app/page");
  const props = { params: Promise.resolve({}), searchParams: Promise.resolve({}) };
  return renderToStaticMarkup(await Home(props));
}

test("without Meta's settings the front page names them and offers no sign-in", async () => {
  const page = await frontPage();
  expect(page).toContain("META_APP_SECRET, META_LOGIN_CONFIG_ID");
  expect(page).not.toContain("META_APP_ID");
  expect(page).not.toContain("Continue with Instagram");
});

test("with them it offers to sign in", async () => {
  vi.stubEnv("META_APP_SECRET", "secret");
  vi.stubEnv("META_LOGIN_CONFIG_ID", "2");
  const page = await frontPage();
  expect(page).toContain("Continue with Instagram");
  expect(page).not.toContain("set up");
});

test("starting a sign-in without them goes back to the front page", async () => {
  const { GET } = await import("@/app/api/auth/instagram/route");
  const response = await GET(new NextRequest("http://localhost:3000/api/auth/instagram"));
  expect(response.headers.get("location")).toBe("http://localhost:3000/");
});
