import { existsSync, globSync } from "node:fs";
import { expect, test } from "vitest";
import { areas, journey, plan, results } from "../../.github/scripts/ci-plan.mjs";

const specs = globSync("tests/e2e/*.spec.ts").sort();
const spec = (name: string) => `tests/e2e/${name}.spec.ts`;
const everything = {
  tests: "all",
  specs,
  shards: expect.any(Array),
  image: true,
  audit: true,
};

test("text alone runs no tests", () => {
  expect(plan(["README.md", "docs/ci.md", ".claude/skills/how/SKILL.md"], specs)).toEqual({
    tests: "none",
    specs: [],
    shards: [],
    image: false,
    audit: false,
  });
});

test("one feature runs the tests that reach it, its browser tests and the whole journey", () => {
  const { tests, specs: chosen, image } = plan(["src/server/scripts.ts", "docs/ci.md"], specs);
  expect(tests).toBe("changed");
  expect(chosen).toEqual([journey, spec("scripts")]);
  expect(image).toBe(false);
});

test("code that no area claims runs every browser test", () => {
  expect(plan(["src/server/scripts.ts", "src/server/brand-new.ts"], specs).specs).toEqual(specs);
});

test("a file nobody thought of runs everything", () => {
  expect(plan(["something-new.config.ts"], specs)).toEqual(everything);
  expect(plan(["pnpm-lock.yaml"], specs)).toEqual(everything);
  expect(plan([".github/workflows/ci.yml"], specs)).toEqual(everything);
  expect(plan([".github/scripts/ci-plan.mjs"], specs)).toEqual(everything);
});

test("no list of changes, as on main, runs everything", () => {
  expect(plan(null, specs)).toEqual(everything);
});

test("tests that nothing imports from still run when what they read changes", () => {
  for (const file of ["eslint.config.mjs", ".github/workflows/codeql.yml", "drizzle/0001_x.sql"])
    expect(plan([file], specs).tests).toBe("all");
});

test("a changed browser test runs, and a deleted one is not asked for", () => {
  expect(plan([spec("home")], specs).specs).toEqual([journey, spec("home")]);
  expect(plan([spec("gone")], specs).specs).toEqual([journey]);
});

test("more browser tests are spread over more machines, up to a limit", () => {
  const many = (count: number) => Array.from({ length: count }, (_, i) => spec(`s${i}`));
  expect(plan(null, many(4)).shards).toEqual([1]);
  expect(plan(null, many(9)).shards).toEqual([1, 2, 3]);
  expect(plan(null, many(500)).shards).toHaveLength(6);
});

test("every area names code and browser tests that exist", () => {
  for (const [path, names] of areas) {
    expect(existsSync(path), path).toBe(true);
    for (const name of names) expect(specs).toContain(spec(name));
  }
  expect(specs).toContain(journey);
});

const jobs = (unit: string, planned = "success") => ({
  plan: { result: planned },
  static: { result: "success" },
  unit: { result: unit },
});

test("a skipped job passes only when the plan left it out", () => {
  const none = plan(["README.md"], specs);
  const some = plan(["src/server/scripts.ts"], specs);
  expect(results(jobs("skipped"), none)).toEqual([]);
  expect(results(jobs("skipped"), some)).toEqual(["unit: skipped"]);
  expect(results(jobs("success"), some)).toEqual([]);
  expect(results(jobs("failure"), some)).toEqual(["unit: failure"]);
  expect(results(jobs("cancelled"), none)).toEqual(["unit: cancelled"]);
});

test("nothing passes when the plan itself failed", () => {
  expect(results(jobs("skipped", "failure"), null)).toContain("plan: failure");
  expect(results(jobs("skipped", "failure"), null)).toContain("unit: skipped");
});
