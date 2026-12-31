import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import tseslint from "typescript-eslint";

// Rules of this project that a check can enforce live here, not in CLAUDE.md.
// Each message says what to do instead.

const database = {
  name: "@/db/client",
  importNames: ["db"],
  message: "Take the database as an argument (`db: Db`), so tests can pass their own.",
};
const programs = {
  name: "node:child_process",
  message: "Use run() from src/media/run.ts, which keeps the app's secrets from the program.",
};
const website = {
  group: ["@/app/*", "@/components/*", "next", "next/*", "react"],
  message: "This code also runs in the worker and in tests. Keep Next.js and React in src/app.",
};
const logging = {
  name: "console",
  message: "Use logError() from src/server/log.ts, which leaves private values out.",
};
const settings = {
  object: "process",
  property: "env",
  message: "Add the setting to src/env.ts, which checks it at startup, and read it with env().",
};

export default defineConfig([
  globalIgnores([
    // Copied from elsewhere, see scripts/update-pstack.sh.
    ".claude/**",
    ".next/**",
    "coverage/**",
    "playwright-report/**",
    "test-results/**",
  ]),
  { linterOptions: { reportUnusedDisableDirectives: "error" } },
  ...nextVitals,
  ...nextTs,
  {
    files: ["**/*.{ts,tsx}"],
    extends: [tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      eqeqeq: "error",
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/switch-exhaustiveness-check": "error",
      // React calls async event handlers just fine.
      "@typescript-eslint/no-misused-promises": [
        "error",
        { checksVoidReturn: { attributes: false } },
      ],
      // The stand-ins are async only to match the real services.
      "@typescript-eslint/require-await": "off",
    },
  },
  {
    files: ["src/**"],
    rules: {
      "no-restricted-globals": ["error", logging],
      "no-restricted-properties": ["error", settings],
      "no-restricted-imports": ["error", { paths: [programs] }],
    },
  },
  {
    files: ["src/server/**", "src/media/**", "src/db/**"],
    rules: {
      "no-restricted-imports": ["error", { paths: [programs, database], patterns: [website] }],
    },
  },
  {
    files: ["src/components/**"],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/server/*", "@/db/*", "@/media/*", "@/env"],
              allowTypeImports: true,
              message: "Components can reach the browser. Import only types from here.",
            },
          ],
        },
      ],
    },
  },
  // The few places these rules point to.
  {
    files: ["src/env.ts", "src/db/migrate.ts", "src/worker.ts", "src/media/run.ts"],
    rules: { "no-restricted-properties": "off" },
  },
  {
    files: ["src/server/log.ts", "src/db/migrate.ts", "src/worker.ts"],
    rules: { "no-restricted-globals": "off" },
  },
  {
    files: ["src/media/run.ts", "src/server/session.ts", "src/server/form.ts"],
    rules: { "no-restricted-imports": "off" },
  },
  {
    files: ["tests/**"],
    rules: {
      // Tests read made-up answers and replace functions, where these only add noise.
      "@typescript-eslint/no-base-to-string": "off",
      "@typescript-eslint/no-misused-promises": "off",
      "@typescript-eslint/no-unsafe-argument": "off",
      "@typescript-eslint/no-unsafe-assignment": "off",
      "@typescript-eslint/no-unsafe-call": "off",
      "@typescript-eslint/no-unsafe-member-access": "off",
      "@typescript-eslint/no-unsafe-return": "off",
      "@typescript-eslint/unbound-method": "off",
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "MemberExpression[property.name=/^(skip|skipIf|only|todo|fixme|fails)$/]:has(Identifier[name=/^(test|it|describe)$/])",
          message: "Fix the test or the code. Every test runs, every time.",
        },
      ],
    },
  },
]);
