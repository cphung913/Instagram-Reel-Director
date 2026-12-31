// Decides what CI runs for a pull request, from the files it changes. Pushes to main run
// everything, so a wrong guess here is caught right after the merge. See docs/ci.md.
import { execFileSync } from "node:child_process";
import { appendFileSync, globSync } from "node:fs";
import { pathToFileURL } from "node:url";

/** The one browser test that goes through the whole app. It runs for every change to the app. */
export const journey = "tests/e2e/finish.spec.ts";

/**
 * Which browser tests cover which code, besides the journey. The first match counts. Code that
 * isn't listed runs all of them, so list only code that a few tests cover well.
 *
 * @type {[path: string, specs: string[]][]}
 */
export const areas = [
  ["src/app/api/auth/", ["sign-in"]],
  ["src/app/api/clips/", ["film"]],
  ["src/app/api/exports/", []],
  ["src/app/api/parts/", ["film", "slow-connection"]],
  ["src/app/ideas/", ["ideas"]],
  ["src/app/page.tsx", ["home", "sign-in", "scripts"]],
  ["src/app/profile/", ["ideas", "slow-connection"]],
  ["src/app/reels/[id]/film/", ["film", "slow-connection"]],
  ["src/app/reels/[id]/finish/", []],
  ["src/app/reels/", ["scripts"]],
  ["src/components/clip-upload.tsx", ["film", "slow-connection"]],
  ["src/components/save-video.tsx", []],
  ["src/media/", ["film"]],
  ["src/server/accounts.ts", ["sign-in", "ideas"]],
  ["src/server/clips.ts", ["film", "scripts"]],
  ["src/server/exports.ts", []],
  ["src/server/ideas.ts", ["ideas"]],
  ["src/server/instagram/", ["sign-in", "ideas"]],
  ["src/server/profiles.ts", ["ideas"]],
  ["src/server/scripts.ts", ["scripts"]],
  ["src/server/writer/", ["ideas", "scripts"]],
];

const nothing = { tests: "none", specs: [], image: false, audit: false };
const everything = { tests: "all", specs: "all", image: true, audit: true };

/** What a changed file needs besides format, lint and types, which always run. */
const rules = [
  [/\.md$|^\.claude\/|^\.railway\/|^\.github\/(dependabot\.yml|ruleset)/, nothing],
  [/^(\.env\.example|\.gitignore|docker-compose\.yml)$/, nothing],
  // Read by tests/unit/project-rules.test.ts, which no import leads to.
  [/^eslint\.config\.mjs$|^\.github\/workflows\/(?!ci\.yml)/, { ...nothing, tests: "all" }],
  [/^\.github\/scripts\/(?!ci-plan)|^scripts\//, { ...nothing, tests: "all" }],
  [/^vitest\.config\.ts$/, { ...nothing, tests: "all" }],
  [/^tests\/(unit|integration)\//, { ...nothing, tests: "changed" }],
  [
    /^tests\/smoke\/|^(playwright\.smoke\.config\.ts|Dockerfile|\.dockerignore)$/,
    { ...nothing, image: true },
  ],
  [/^playwright\.config\.ts$|^tests\/e2e\/support/, { ...nothing, specs: "all" }],
  // What only the real image shows: settings, starting the worker, migrating, the health check.
  [
    /^src\/(env|worker|db\/migrate)\.ts$|^src\/app\/api\/health\//,
    { ...nothing, tests: "changed", specs: "all", image: true },
  ],
];

function needs(file) {
  const rule = rules.find(([pattern]) => pattern.test(file));
  if (rule) return rule[1];
  if (/^tests\/e2e\/[\w-]+\.spec\.ts$/.test(file)) return { ...nothing, specs: [file] };
  if (!file.startsWith("src/")) return everything;
  const area = areas.find(([path]) => file.startsWith(path));
  const specs = area ? area[1].map((name) => `tests/e2e/${name}.spec.ts`) : "all";
  return { ...nothing, tests: "changed", specs: specs === "all" ? specs : [journey, ...specs] };
}

const SPECS_PER_MACHINE = 4;
// GitHub runs 20 jobs at once for a free account, and other pull requests need some too.
const MAX_MACHINES = 6;

/** What to run for these changed files. `null` means everything. */
export function plan(files, allSpecs) {
  const all = files ? files.map(needs) : [everything];
  const wanted = all.some((need) => need.specs === "all")
    ? allSpecs
    : all.flatMap((need) => need.specs);
  // The journey goes along with any browser test.
  const specs = allSpecs.filter(
    (spec) => wanted.includes(spec) || (wanted.length > 0 && spec === journey),
  );
  const machines = Math.min(Math.ceil(specs.length / SPECS_PER_MACHINE), MAX_MACHINES);
  return {
    tests: ["all", "changed"].find((kind) => all.some((need) => need.tests === kind)) ?? "none",
    specs,
    shards: Array.from({ length: machines }, (_, index) => index + 1),
    image: all.some((need) => need.image),
    audit: all.some((need) => need.audit),
  };
}

/** The jobs that stop a merge. A skipped job is one of them unless the plan left it out. */
export function results(jobs, planned) {
  const leftOut = planned && {
    unit: planned.tests === "none",
    e2e: planned.specs.length === 0,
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
  const { GITHUB_EVENT_NAME, GITHUB_OUTPUT, GITHUB_STEP_SUMMARY, JOBS, PLAN } = process.env;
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
  const planned = plan(files, globSync("tests/e2e/*.spec.ts").sort());
  const json = JSON.stringify(planned);
  console.log(json);
  appendFileSync(GITHUB_OUTPUT, `plan=${json}\n`);
  const list = (names) => names.map((name) => `\`${name}\``).join(", ") || "none";
  appendFileSync(
    GITHUB_STEP_SUMMARY,
    [
      `**What this run checks** (${files ? `${files.length} changed files` : "everything"})`,
      "",
      `- Format, lint and types: always`,
      `- Unit and integration tests: ${planned.tests}`,
      `- Browser tests: ${list(planned.specs)}`,
      `- Production image: ${planned.image ? "yes" : "no"}`,
      `- Dependency audit: ${planned.audit ? "yes" : "no"}`,
      "",
    ].join("\n"),
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
