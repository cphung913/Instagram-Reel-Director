import { existsSync, globSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { areas, plan, readTests, results } from "../../.github/scripts/ci-plan.mjs";

const files = globSync("tests/e2e/**/*.spec.ts");
const tests = files.flatMap((file) => readTests(file, readFileSync(file, "utf8")));
const allTags = [...new Set(tests.flatMap((t) => t.tags))].sort();
const everything = { code: true, tests: "all", tags: allTags, image: true, audit: true };

test("text alone runs nothing but the formatting check", () => {
  expect(plan(["README.md", "docs/ci.md", ".claude/skills/how/SKILL.md"], tests)).toEqual({
    code: false,
    tests: "none",
    tags: [],
    grep: "",
    shards: [],
    labels: [],
    image: false,
    audit: false,
  });
});

test("one feature runs the tests that reach it, its browser tests and the whole journey", () => {
  const planned = plan(["src/server/scripts.ts", "docs/ci.md"], tests);
  expect(planned).toMatchObject({ code: true, tests: "changed", image: false, audit: false });
  expect(planned.tags).toEqual(["core", "scripts"]);
  expect(planned.labels).toEqual(["tests: scripts"]);
});

test("code that no area claims runs every browser test", () => {
  const planned = plan(["src/server/scripts.ts", "src/server/brand-new.ts"], tests);
  expect(planned.tags).toEqual(allTags);
  expect(planned.labels).toEqual(["tests: all"]);
});

test("a file nobody thought of runs everything", () => {
  for (const file of [
    "something-new.config.ts",
    "pnpm-lock.yaml",
    ".github/workflows/ci.yml",
    ".github/scripts/ci-plan.mjs",
  ])
    expect(plan([file], tests), file).toMatchObject(everything);
});

test("no list of changes, as on main, runs everything", () => {
  expect(plan(null, tests)).toMatchObject(everything);
});

test("tests that nothing imports from still run when what they read changes", () => {
  for (const file of [
    "eslint.config.mjs",
    ".github/workflows/codeql.yml",
    "drizzle/0001_x.sql",
    "src/worker.ts",
    "src/app/globals.css",
    ".env.example",
  ])
    expect(plan([file], tests).tests, file).toBe("all");
});

test("what hears the words for captions is tried in the image, which has the speech model", () => {
  for (const file of [
    "src/media/hear.ts",
    "src/media/transcribe.mjs",
    "scripts/get-speech-model.mjs",
  ])
    expect(plan([file], tests), file).toMatchObject({ image: true, tags: ["core", "finish"] });
});

test("changed styles and deleting an account run the browser tests that show them", () => {
  expect(plan(["src/app/globals.css"], tests).tags).toEqual(allTags);
  expect(plan(["src/server/profiles.ts"], tests).tags).toContain("account");
});

test("the settings of the browser tests are checked when they change", () => {
  expect(plan(["playwright.config.ts"], tests)).toMatchObject({ tests: "changed", tags: allTags });
});

test("a label adds tests and never takes any away", () => {
  const script = ["src/server/scripts.ts"];
  expect(plan(script, tests, ["tests: film", "bug"]).tags).toEqual(["core", "film", "scripts"]);
  expect(plan(script, tests, ["tests: none", "tests: typo"]).tags).toEqual(["core", "scripts"]);
  expect(plan(["README.md"], tests, ["tests: all"]).tags).toEqual(allTags);
});

test("a changed browser test runs, and a deleted one asks for nothing", () => {
  expect(plan(["tests/e2e/film.spec.ts"], tests).tags).toEqual(["film"]);
  expect(plan(["tests/e2e/gone.spec.ts"], tests).tags).toEqual([]);
  expect(plan(["tests/e2e/accounts.ts"], tests)).toMatchObject({ tags: allTags, image: false });
});

test("a tag doesn't match a longer one", () => {
  const { grep } = plan(["tests/e2e/film.spec.ts"], tests);
  expect("a take @film").toMatch(new RegExp(grep));
  expect("a take @film @home").toMatch(new RegExp(grep));
  expect("a take @film-later").not.toMatch(new RegExp(grep));
});

test("more browser tests are spread over more machines, up to a limit", () => {
  const many = (count: number) =>
    Array.from({ length: count }, () => ({ file: "x", title: "x", tags: ["core"] }));
  expect(plan(null, many(16)).shards).toEqual([1]);
  expect(plan(null, many(40)).shards).toEqual([1, 2, 3]);
  expect(plan(null, many(900)).shards).toHaveLength(6);
});

test("every browser test has a tag, or a pull request would never run it", () => {
  for (const file of files) {
    const calls = readFileSync(file, "utf8").match(/\btest(\.describe)?\(/g) ?? [];
    expect(readTests(file, readFileSync(file, "utf8")), file).toHaveLength(calls.length);
  }
  expect(tests.filter((t) => t.tags.length === 0)).toEqual([]);
});

test("every area names code that exists and tags that are used, and every tag has an area", () => {
  for (const [path, tags] of areas) {
    expect(existsSync(path), path).toBe(true);
    for (const tag of tags) expect(allTags).toContain(tag);
  }
  expect([...new Set(["core", ...areas.flatMap(([, tags]) => tags)])].sort()).toEqual(allTags);
});

const jobs = (unit: string, planned = "success") => ({
  plan: { result: planned },
  static: { result: "success" },
  unit: { result: unit },
});

test("a skipped job passes only when the plan left it out", () => {
  const none = plan(["README.md"], tests);
  const some = plan(["src/server/scripts.ts"], tests);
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
