import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    include: ["tests/unit/**/*.test.ts"],
    coverage: {
      provider: "v8",
      // Pages and components are covered by the Playwright tests instead.
      include: ["src/**/*.ts"],
      exclude: ["src/app/**"],
      reporter: ["text", "html", "json-summary"],
      thresholds: { statements: 80, branches: 75, functions: 80, lines: 80 },
    },
  },
});
