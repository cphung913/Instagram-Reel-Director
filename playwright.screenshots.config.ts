import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// Retakes the pictures in the README: `pnpm screenshots`. Not part of CI.
export default defineConfig({
  ...base,
  testDir: "tests/screenshots",
  timeout: 120_000,
  projects: [
    {
      name: "readme",
      use: {
        viewport: { width: 390, height: 780 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
        launchOptions: { executablePath: process.env.CHROMIUM_PATH },
      },
    },
  ],
});
