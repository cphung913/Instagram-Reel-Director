import { globSync, readFileSync } from "node:fs";
import { ESLint } from "eslint";
import { beforeAll, expect, test } from "vitest";

const eslint = new ESLint();

/** What lint says when this code is put in that file. */
async function complaints(filePath: string, code: string) {
  const [result] = await eslint.lintText(code, { filePath });
  return result!.messages.map((message) => message.message).join("\n");
}

// The first use loads every rule and the types of the whole project. That took 28 seconds in CI, next
// to the tests that convert video, and grows with the project.
beforeAll(() => complaints("src/server/ideas.ts", ""), 180_000);

test.each([
  ["src/server/ideas.ts", 'export { db } from "@/db/client";', "Take the database as an argument"],
  ["src/server/ideas.ts", 'import "next/headers";', "Keep Next.js and React in"],
  ["src/server/ideas.ts", 'import "node:child_process";', "Use run() from src/media/run.ts"],
  ["src/app/page.tsx", 'import "node:child_process";', "Use run() from src/media/run.ts"],
  ["src/server/ideas.ts", 'export { db } from "../db/client";', "Take the database as an argument"],
  ["src/server/ideas.ts", 'import "../app/page";', "Keep pages in src/app"],
  ["src/server/form.ts", 'import "child_process";', "Use run() from src/media/run.ts"],
  ["src/worker.ts", 'import "next/headers";', "Keep Next.js and React in"],
  ["src/worker.ts", 'console.error("x");', "Unexpected console statement"],
  ["src/server/ideas.ts", 'export { env } from "node:process";', "Read settings with env()"],
  ["src/components/shell.tsx", 'export { env } from "../env";', "Import only types from here"],
  ["src/server/ideas.ts", 'console.error("x");', "Use logError()"],
  ["src/server/ideas.ts", "export const url = process.env.APP_URL;", "Add the setting to src/env"],
  ["src/components/shell.tsx", 'export { env } from "@/env";', "Import only types from here"],
  ["src/server/ideas.ts", "Promise.resolve();", "Promises must be awaited"],
  ["tests/unit/env.test.ts", 'test.skip("x", () => {});', "Every test runs, every time"],
  ["tests/unit/env.test.ts", 'test.describe.only("x", () => {});', "Every test runs, every time"],
])("lint refuses in %s: %s", { timeout: 30_000 }, async (file, code, message) => {
  expect(await complaints(file, code)).toContain(message);
});

test("GitHub Actions are pinned to a commit, with the version in a comment", () => {
  const files = globSync([".github/workflows/*.{yml,yaml}", ".github/actions/*/action.{yml,yaml}"]);
  const used = files.flatMap((file) =>
    [...readFileSync(file, "utf8").matchAll(/^[\s-]*uses:\s*(.+)/gm)].map((match) => match[1]!),
  );
  const loose = used.filter(
    (action) => !action.startsWith("./") && !/^[\w./-]+@[0-9a-f]{40} # v\d/.test(action),
  );
  expect(used.length).toBeGreaterThan(5);
  expect(loose).toEqual([]);
});
