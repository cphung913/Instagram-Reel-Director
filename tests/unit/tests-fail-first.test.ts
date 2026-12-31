import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { checkTests, type Result } from "../../scripts/tests-fail-first";

// A small project with a commit from before a change and the files from after it.
const root = mkdtempSync(path.join(tmpdir(), "fail-first-test-"));
const git = (...args: string[]) =>
  execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], {
    cwd: root,
    encoding: "utf8",
  }).trim();
function write(files: Record<string, string>) {
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  }
}
function commit() {
  git("add", ".");
  git("commit", "--quiet", "--message", "x");
  return git("rev-parse", "HEAD");
}

const imports = `import { describe, expect, test } from "vitest";
import * as shop from "../../src/shop";
`;
let results: Result[];
const outcome = (title: string) =>
  results.filter((result) => result.test.endsWith(title)).map((result) => result.outcome);

beforeAll(() => {
  git("init", "--quiet");
  write({
    ".gitignore": "node_modules\n",
    "vitest.config.ts": `export default {
      test: { projects: [{ test: { name: "unit", include: ["tests/unit/**/*.test.ts"] } }] },
    };`,
    "src/shop.ts": "export const price = (n: number) => n * 2;",
    "tests/unit/shop.test.ts": `${imports}
test("untouched", () => { expect(shop.price(0)).toBe(0); });
test("reformatted and renamed", () => { expect(shop.price(0)).toBe(0) });
test("edited", () => { expect(shop.price(0)).toBe(0); });
test.each([["old", 0, 0]])("row %s", (_, n, cost) => { expect(shop.price(n)).toBe(cost); });
// Passes before: an old reason.
test("old reason", () => { expect(shop.price(0)).toBe(0); });
`,
  });
  symlinkSync(path.resolve("node_modules"), path.join(root, "node_modules"));
  const base = commit();
  write({
    "src/shop.ts": `export const price = (n: number) => n * 3;
export const tax = (n: number) => n;`,
    "src/gift.ts": "export const gift = true;",
    "tests/unit/shop.test.ts": `${imports}
test("untouched", () => { expect(shop.price(0)).toBe(0); });
test("a new name", () => {
  // Reformatted.
  expect(shop.price(0)).toBe(0);
});
test("edited", () => { expect(shop.price(0)).not.toBe(1); });
test.each([["old", 0, 0], ["good", 1, 3], ["useless", 0, 0]])("row %s", (_, n, cost) => { expect(shop.price(n)).toBe(cost); });
// Passes before: an old reason.
test("old reason", () => { expect(shop.price(0)).not.toBe(2); });

test("proves the change", () => { expect(shop.price(1)).toBe(3); });
test("proves an error", async () => {
  await expect(Promise.reject(new Error(String(shop.price(1))))).rejects.toThrow("3");
});
test("proves nothing", () => { expect(shop.price(0)).toBe(0); expect(true).toBe(true); });
test("calls what is new", () => { expect(shop.tax(1)).toBe(1); });
test("accepts any error", () => { expect(() => shop.tax(1).toFixed(200)).toThrow(); });
// Passes before: nothing covered this.
test("has a reason", () => { expect(shop.price(2)).toBeGreaterThan(3); });
// Passes before:
test("has an empty reason", () => { expect(shop.price(2)).toBeGreaterThan(2); });
// Passes before: but it doesn't.
test("needs no reason", () => { expect(shop.price(2)).toBe(6); });
// Passes before: a reason for the group.
describe("group", () => {
  test("in a group", () => { expect(shop.price(2)).toBeGreaterThan(1); });
  test("in a group and proven", () => { expect(shop.price(3)).toBe(9); });
});
`,
    "tests/unit/gift.test.ts": `import { expect, test } from "vitest";
import { gift } from "../../src/gift";
test("uses a new file", () => { expect(gift).toBe(true); });
`,
    "tests/unit/broken.test.ts": `import { test } from "vitest";
import "./no-such-file";
test("never loads", () => {});
`,
  });
  results = checkTests(root, base);
}, 60_000);
afterAll(() => rmSync(root, { recursive: true, force: true }));

test("a test that fails on the old code is proven", () => {
  expect(outcome("proves the change")).toEqual(["proven"]);
  expect(outcome("proves an error")).toEqual(["proven"]);
});

test("a new or edited test that passes on the old code is refused", () => {
  expect(outcome("proves nothing")).toEqual(["passed"]);
  expect(outcome("accepts any error")).toEqual(["passed"]);
  expect(outcome("edited")).toEqual(["passed"]);
});

test("tests that didn't change, or only got a new name or layout, are left alone", () => {
  expect(results).not.toEqual([]);
  expect(outcome("untouched")).toEqual([]);
  expect(outcome("a new name")).toEqual([]);
});

test("only the new rows of a table are checked", () => {
  expect(outcome("row old")).toEqual([]);
  expect(outcome("row good")).toEqual(["proven"]);
  expect(outcome("row useless")).toEqual(["passed"]);
});

test("a test that fails only because the code is new goes to the reviewer", () => {
  expect(outcome("calls what is new")).toEqual(["unproven"]);
  expect(outcome("uses a new file")).toEqual(["unproven"]);
});

test("a file that can't load for another reason is refused", () => {
  expect(outcome("never loads")).toEqual(["broken"]);
});

test("a written reason lets a test pass on the old code, also for a group", () => {
  expect(outcome("has a reason")).toEqual(["allowed"]);
  expect(outcome("in a group")).toEqual(["allowed"]);
  expect(outcome("in a group and proven")).toEqual(["proven"]);
});

test("a reason that is empty, left from an earlier change or not needed doesn't count", () => {
  expect(outcome("has an empty reason")).toEqual(["passed"]);
  expect(outcome("old reason")).toEqual(["passed"]);
  expect(outcome("needs no reason")).toEqual(["unneeded"]);
});

test("without a change to the code, new tests go to the reviewer", () => {
  const base = commit();
  write({
    "README.md": "Only words.",
    "tests/unit/more.test.ts": `${imports}test("more", () => { expect(shop.tax(2)).toBe(2); });`,
  });
  expect(checkTests(root, base)).toMatchObject([
    { test: "tests/unit/more.test.ts > more", outcome: "unproven" },
  ]);
});
