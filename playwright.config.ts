import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.E2E_PORT ?? 3100);
const baseURL = `http://localhost:${port}`;
const ci = Boolean(process.env.CI);
// For machines with their own Chromium instead of Playwright's download.
const launchOptions = { executablePath: process.env.CHROMIUM_PATH };

const env = {
  DATABASE_URL: process.env.E2E_DATABASE_URL ?? "postgres://reel:reel@localhost:5432/reel_dev",
  APP_URL: baseURL,
  SESSION_SECRET: "end-to-end-tests-only-session-secret",
  TOKEN_ENCRYPTION_KEY: "end-to-end-tests-only-encryption-key",
  FAKE_SERVICES: "true",
  STORAGE_DIR: "test-results/storage",
};

export default defineConfig({
  testDir: "tests/e2e",
  forbidOnly: ci,
  // One retry records a trace. A test that needs it still fails the run.
  retries: ci ? 1 : 0,
  failOnFlakyTests: ci,
  reporter: ci ? [["github"], ["html", { open: "never" }]] : "list",
  use: { baseURL, trace: "on-first-retry", screenshot: "only-on-failure" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], launchOptions } },
    // Reels are filmed on a phone, so CI also runs iPhone Safari's engine.
    ci
      ? { name: "phone", use: devices["iPhone 15"] }
      : { name: "phone", use: { ...devices["Pixel 7"], launchOptions } },
  ],
  webServer: [
    {
      command: `pnpm db:migrate && pnpm build && pnpm start --port ${port}`,
      url: `${baseURL}/api/health`,
      reuseExistingServer: false,
      timeout: 180_000,
      env,
    },
    { command: "pnpm worker", wait: { stdout: /Worker is ready/ }, env },
  ],
});
