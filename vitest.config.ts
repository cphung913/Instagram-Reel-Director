import path from "node:path";
import { defineConfig } from "vitest/config";

const alias = { "@": path.resolve(import.meta.dirname, "src") };

export default defineConfig({
  test: {
    projects: [
      { resolve: { alias }, test: { name: "unit", include: ["tests/unit/**/*.test.ts"] } },
      {
        resolve: { alias },
        test: {
          name: "integration",
          include: ["tests/integration/**/*.test.ts"],
          // Some of these make and convert real video.
          testTimeout: 20_000,
          globalSetup: "tests/support/database.ts",
        },
      },
    ],
    coverage: {
      provider: "v8",
      // Pages and components are covered by the Playwright tests instead.
      include: ["src/**/*.ts"],
      exclude: [
        "src/app/**",
        "src/server/{session,form}.ts",
        "src/server/*/{fake,index}.ts",
        "src/db/migrate.ts",
        "src/worker.ts",
      ],
      reporter: ["text", "html", "json-summary"],
      thresholds: { statements: 80, branches: 75, functions: 80, lines: 80 },
    },
  },
});
