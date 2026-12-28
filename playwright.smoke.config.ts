import { defineConfig, devices } from "@playwright/test";

// Checks a deployed copy. It signs nobody in and changes nothing.
export default defineConfig({
  testDir: "tests/smoke",
  forbidOnly: true,
  retries: 1,
  reporter: [["github"], ["list"]],
  use: {
    ...devices["Desktop Chrome"],
    baseURL: process.env.SMOKE_URL,
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  },
});
