// Decides what CI runs for a pull request, from the files it changes. Pushes to main run
// everything, so a wrong guess here is caught right after the merge. See docs/ci.md.
import { execFileSync } from "node:child_process";
import { appendFileSync, globSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

/** The tag of the browser test that goes through the whole app. Every change to the app runs it. */
const core = "core";

/**
 * Which tags cover which code. A browser test says in its file which tags it has. The first match
 * counts. Code that isn't listed runs every browser test.
 *
 * @type {[path: string, tags: string[]][]}
 */
export const areas = [
  ["src/app/api/auth/", ["sign-in"]],
  ["src/app/api/clips/", ["film"]],
  ["src/app/api/exports/", ["finish"]],
  ["src/app/api/parts/", ["film"]],
  ["src/app/ideas/", ["ideas"]],
  ["src/app/page.tsx", ["home", "sign-in"]],
  ["src/app/profile/", ["profile", "account"]],
  ["src/app/reels/[id]/film/", ["film"]],
  ["src/app/reels/[id]/finish/", ["finish"]],
  ["src/app/reels/", ["scripts"]],
  ["src/app/signed-in/", ["sign-in"]],
  ["src/components/clip-upload.tsx", ["film"]],
  ["src/components/fold.tsx", ["film"]],
  ["src/components/gaps.tsx", ["film", "scripts"]],
  ["src/components/instagram-sign-in.tsx", ["sign-in"]],
  ["src/components/save-video.tsx", ["finish"]],
  ["src/components/take-critique.tsx", ["film"]],
  ["src/gaps.ts", ["film", "scripts"]],
  ["src/components/uploads.ts", ["film"]],
  ["src/components/uploads-elsewhere.tsx", ["film"]],
  ["src/media/", ["film", "finish"]],
  ["src/server/accounts.ts", ["sign-in", "account"]],
  ["src/server/clips.ts", ["film", "finish", "scripts"]],
  ["src/server/exports.ts", ["finish"]],
  ["src/server/critic/", ["film"]],
  ["src/server/gemini.ts", ["film", "profile", "ideas", "scripts"]],
  ["src/server/ideas.ts", ["ideas"]],
  ["src/server/instagram/", ["sign-in", "profile"]],
  ["src/server/profiles.ts", ["profile", "ideas", "account"]],
  ["src/server/scripts.ts", ["scripts"]],
  ["src/server/writer/", ["profile", "ideas", "scripts"]],
];

const nothing = { code: false, tests: "none", tags: [], image: false, audit: false };
const code = { ...nothing, code: true };
const everything = { code: true, tests: "all", tags: "all", image: true, audit: true };

/** What a changed file needs. Only text needs no `code` checks: lint, types and the like. */
const rules = [
  [/\.md$|^\.claude\//, nothing],
  [/^\.railway\/|^\.github\/(dependabot\.yml|ruleset)/, code],
  [/^(\.gitignore|docker-compose\.yml)$/, code],
  // Read by tests/unit/project-rules.test.ts, which no import leads to.
  [/^eslint\.config\.mjs$|^\.github\/workflows\/(?!ci\.yml)/, { ...code, tests: "all" }],
  // No import leads to the script, and only the image has the speech model.
  [
    /^src\/media\/(hear\.ts|transcribe\.mjs)$|^scripts\/get-speech-model\.mjs$/,
    { ...code, tests: "all", tags: [core, "finish"], image: true },
  ],
  [/^\.github\/scripts\/(?!ci-plan)|^scripts\//, { ...code, tests: "all" }],
  [/^vitest\.config\.ts$/, { ...code, tests: "all" }],
  // Read as text by tests/unit/e2e-settings.test.ts and tests/unit/covers.test.ts.
  [/^\.env\.example$/, { ...code, tests: "all" }],
  [/^src\/app\/globals\.css$/, { ...code, tests: "all", tags: "all" }],
  [/^tests\/(unit|integration)\//, { ...code, tests: "changed" }],
  [
    /^tests\/smoke\/|^(playwright\.smoke\.config\.ts|Dockerfile|\.dockerignore)$/,
    { ...code, image: true },
  ],
  [
    /^playwright\.config\.ts$|^tests\/e2e\/(?!.*\.spec\.ts$)/,
    { ...code, tests: "changed", tags: "all" },
  ],
  // What only the real image shows: settings, starting the worker, migrating, the health check.
  // tests/integration/worker.test.ts starts the worker as a program, so no import leads to it.
  [/^src\/worker\.ts$/, { ...code, tests: "all", tags: "all", image: true }],
  [
    /^src\/(env|db\/migrate)\.ts$|^src\/app\/api\/health\//,
    { ...code, tests: "changed", tags: "all", image: true },
  ],
];

/** Tests with their tags, read from a browser test's file. */
export function readTests(file, source) {
  return [...source.matchAll(/^test\(\s*"(.*?)",\s*(?:\{ tag: (.*?) \})?/gm)].map(
    ([, title, tags = ""]) => ({
      file,
      title,
      tags: [...tags.matchAll(/"@([\w-]+)"/g)].map((tag) => tag[1]),
    }),
  );
}

function needs(file, tests) {
  const rule = rules.find(([pattern]) => pattern.test(file));
  if (rule) return rule[1];
  if (/^tests\/e2e\/.+\.spec\.ts$/.test(file))
    return { ...code, tags: tests.filter((t) => t.file === file).flatMap((t) => t.tags) };
  if (!file.startsWith("src/")) return everything;
  const area = areas.find(([path]) => file.startsWith(path));
  return { ...code, tests: "changed", tags: area ? [core, ...area[1]] : "all" };
}

const TESTS_PER_MACHINE = 16;
// GitHub runs 20 jobs at once for a free account, and other pull requests need some too.
const MAX_MACHINES = 6;

/** The label of a pull request that asks for the browser tests with this tag. */
const LABEL = /^tests: ([\w-]+)$/;

/**
 * What to run for these changed files. `null` means everything. Labels can only add tests, so a
 * missing or wrong one never hides a test that the files ask for.
 */
export function plan(files, tests, labels = []) {
  const all = files ? files.map((file) => needs(file, tests)) : [everything];
  const asked = labels.flatMap((label) => label.match(LABEL)?.[1] ?? []);
  const known = [...new Set(tests.flatMap((test) => test.tags))].sort();
  const every = asked.includes("all") || all.some((need) => need.tags === "all");
  const wanted = every ? known : [...asked, ...all.flatMap((need) => need.tags)];
  const tags = known.filter((tag) => wanted.includes(tag));
  const count = tests.filter((test) => test.tags.some((tag) => tags.includes(tag))).length;
  const machines = Math.min(Math.ceil(count / TESTS_PER_MACHINE), MAX_MACHINES);
  return {
    code: all.some((need) => need.code),
    tests: ["all", "changed"].find((kind) => all.some((need) => need.tests === kind)) ?? "none",
    tags,
    // Matches the whole tag, so @film doesn't also mean @film-later.
    grep: tags.length ? `@(${tags.join("|")})(\\s|$)` : "",
    shards: Array.from({ length: machines }, (_, index) => index + 1),
    labels: every ? ["tests: all"] : tags.filter((tag) => tag !== core).map((t) => `tests: ${t}`),
    image: all.some((need) => need.image),
    audit: all.some((need) => need.audit),
  };
}

/** The jobs that stop a merge. A skipped job is one of them unless the plan left it out. */
export function results(jobs, planned) {
  const leftOut = planned && {
    unit: planned.tests === "none",
    e2e: planned.tags.length === 0,
    image: !planned.image,
    dependencies: !planned.audit,
  };
  return Object.entries(jobs)
    .filter(([job, { result }]) => {
      if (result === "success") return false;
      return !(result === "skipped" && leftOut?.[job]);
    })
    .map(([job, { result }]) => `${job}: ${result}`);
}

function main() {
  const { GITHUB_EVENT_NAME, GITHUB_OUTPUT, GITHUB_STEP_SUMMARY, JOBS, LABELS, PLAN } = process.env;
  if (JOBS) {
    const bad = results(JSON.parse(JOBS), PLAN ? JSON.parse(PLAN) : null);
    console.log(
      bad.length ? `Not passed:\n${bad.join("\n")}` : "Everything that had to run passed",
    );
    process.exitCode = bad.length ? 1 : 0;
    return;
  }
  // A pull request is checked out merged into its base, so the first parent is the base.
  const files =
    GITHUB_EVENT_NAME === "pull_request"
      ? execFileSync("git", ["diff", "--name-only", "--no-renames", "-z", "HEAD^1", "HEAD"], {
          encoding: "utf8",
        })
          .split("\0")
          .filter(Boolean)
      : null;
  const tests = globSync("tests/e2e/**/*.spec.ts").flatMap((file) =>
    readTests(file, readFileSync(file, "utf8")),
  );
  const planned = plan(files, tests, JSON.parse(LABELS || "null") ?? []);
  const json = JSON.stringify(planned);
  console.log(json);
  appendFileSync(GITHUB_OUTPUT, `plan=${json}\n`);
  appendFileSync(
    GITHUB_STEP_SUMMARY,
    [
      `**What this run checks** (${files ? `${files.length} changed files` : "everything"})`,
      "",
      `- Formatting: always`,
      `- Lint, types and migrations: ${planned.code ? "yes" : "no"}`,
      `- Unit and integration tests: ${planned.tests}`,
      `- Browser tests tagged: ${planned.tags.join(", ") || "none"}`,
      `- Production image: ${planned.image ? "yes" : "no"}`,
      `- Dependency audit: ${planned.audit ? "yes" : "no"}`,
      "",
    ].join("\n"),
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
