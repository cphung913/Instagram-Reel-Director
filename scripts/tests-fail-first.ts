// Runs the unit tests that a change adds or edits against the code from before it. They must fail
// there, or they don't show that the change works. See "Tests that fail first" in
// docs/conventions.md.
//
//   pnpm test:fail-first [commit from before the change]
import { execFileSync, spawnSync } from "node:child_process";
import {
  appendFileSync,
  cpSync,
  existsSync,
  globSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

const headings = {
  passed: "Refused: these pass without the change, so they don't show that it works",
  unneeded: 'Refused: these fail without the change, so take away their "Passes before" comment',
  broken: "Refused: these files couldn't load, and not because of something this change adds",
  unproven: "For the reviewer: a failure without the change doesn't say much here",
  allowed:
    'For the reviewer: these pass without the change, and a "Passes before" comment says why',
  proven: "Proven: these fail without the change",
};
type Outcome = keyof typeof headings;
export type Result = { test: string; outcome: Outcome; why: string };
const REFUSED: Outcome[] = ["passed", "unneeded", "broken"];

/** One `test(...)` in a file, or one `test.each(...)(...)` with its rows. */
type Written = {
  start: number;
  end: number;
  title: string;
  /** What it does, without its title, layout and comments. */
  body: string;
  rows: string[] | undefined;
  /** The "Passes before" comments above it, its groups and the top of the file. */
  reasons: string[];
};
type Ran = {
  fullName: string;
  status: string;
  failureMessages: string[];
  location: { line: number; column: number };
};
type RanFile = { name: string; message: string; assertionResults: Ran[] };

function readTests(name: string, text: string) {
  const file = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true);
  const words = (node: ts.Node): string[] =>
    node.getChildCount(file) ? node.getChildren(file).flatMap(words) : [node.getText(file)];
  // Formatting adds and removes a comma at the end of a list.
  const plain = (node: ts.Node) =>
    words(node)
      .join(" ")
      .replace(/ ,(?= [)\]}])/g, "");
  const reasonsAbove = (node: ts.Node) =>
    (ts.getLeadingCommentRanges(text, node.getFullStart()) ?? []).flatMap(
      ({ pos, end }) => /^\/\/ Passes before: *(\S.*)/.exec(text.slice(pos, end))?.[1] ?? [],
    );
  const tests: Written[] = [];
  function visit(node: ts.Node, reasons: string[]) {
    if (ts.isStatement(node)) reasons = [...reasons, ...reasonsAbove(node)];
    if (ts.isCallExpression(node) && /^(test|it)\b/.test(node.expression.getText(file))) {
      const [title, ...rest] = node.arguments;
      const table = ts.isCallExpression(node.expression) ? node.expression.arguments[0] : undefined;
      tests.push({
        start: node.getStart(file),
        end: node.getEnd(),
        title: title && ts.isStringLiteralLike(title) ? title.text : "a test",
        body: rest.map(plain).join(),
        rows: table && ts.isArrayLiteralExpression(table) ? table.elements.map(plain) : undefined,
        reasons,
      });
      return;
    }
    ts.forEachChild(node, (child) => visit(child, reasons));
  }
  visit(file, file.statements[0] ? reasonsAbove(file.statements[0]) : []);
  return { file, tests };
}

/** What each new or edited unit test in `root` does on the code of the commit `base`. */
export function checkTests(root: string, base: string): Result[] {
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const lines = (text: string) => text.split("\n").filter(Boolean);

  const before = lines(git("ls-tree", "-r", "--name-only", base, "tests"))
    .filter((name) => name.endsWith(".test.ts"))
    .flatMap((name) => readTests(name, git("show", `${base}:${name}`)).tests);
  const oldReasons = new Set(before.flatMap((test) => test.reasons));
  const changed = globSync("tests/unit/**/*.test.ts", { cwd: root })
    .sort()
    .map((name) => {
      const { file, tests } = readTests(name, readFileSync(path.join(root, name), "utf8"));
      const edited = tests.flatMap((test) => {
        const same = before.filter((old) => old.body === test.body);
        const oldRows = new Set(same.flatMap((old) => old.rows ?? []));
        const isNew = (row: string) => !oldRows.has(row);
        if (test.rows ? !test.rows.some(isNew) : same.length > 0) return [];
        const reason = test.reasons.findLast((text) => !oldReasons.has(text));
        return [{ ...test, isNew, reason }];
      });
      return { name, file, edited };
    })
    .filter(({ edited }) => edited.length > 0);
  if (changed.length === 0) return [];

  const added = lines(git("ls-files", "--others", "--exclude-standard"));
  const touched = [...lines(git("diff", "--name-only", "--no-renames", base)), ...added];
  if (!touched.some((name) => !name.startsWith("tests/") && !name.endsWith(".md")))
    return changed.flatMap(({ name, edited }) =>
      edited.map(({ title }) => ({
        test: `${name} > ${title}`,
        outcome: "unproven" as const,
        why: "Only tests changed, so there is no older code to try it on.",
      })),
    );
  added.push(...lines(git("diff", "--name-only", "--no-renames", "--diff-filter=A", base)));
  /** Whether a file that didn't load asked for one that this change adds. */
  const wantsNewFile = (message: string) =>
    [...message.matchAll(/['"]([^'"\s]+)['"]/g)].some(([, wanted]) => {
      const end = wanted!.replace(/^(@\/|\/|(\.\.?\/)+)/, "").replace(/\.\w+$/, "");
      return added.some((name) => `/${name.replace(/(\/index)?\.\w+$/, "")}`.endsWith(`/${end}`));
    });

  const ran = runOnOldCode(
    root,
    base,
    changed.map(({ name }) => name),
    git,
  );
  return changed.flatMap(({ name, file, edited }) => {
    const result = ran.get(name);
    if (!result?.assertionResults.length) {
      const message = result?.message || "Vitest didn't report this file.";
      const expected = wantsNewFile(message);
      return edited.map(({ title, reason }): Result => ({
        test: `${name} > ${title}`,
        outcome: expected ? "unproven" : reason ? "allowed" : "broken",
        why: expected ? "It uses a file that this change adds." : (reason ?? firstLine(message)),
      }));
    }
    const checked = edited.map((test) => {
      const runs = result.assertionResults.filter(({ location }) => {
        const at = file.getPositionOfLineAndCharacter(location.line - 1, location.column - 1);
        return test.start <= at && at < test.end;
      });
      if (runs.length === 0) throw new Error(`Can't find the result of "${test.title}" in ${name}`);
      const { rows, isNew, reason } = test;
      return {
        reason,
        runs: runs.length === rows?.length ? runs.filter((_, i) => isNew(rows[i]!)) : runs,
      };
    });
    // A reason above a group is needed as long as one test in the group passes.
    const needed = new Set(
      checked
        .filter(({ runs }) => runs.some(({ status }) => status !== "failed"))
        .map(({ reason }) => reason),
    );
    return checked.flatMap(({ runs, reason }) =>
      runs.map((run): Result => {
        const test = `${name} > ${run.fullName}`;
        if (run.status !== "failed")
          return { test, outcome: reason ? "allowed" : "passed", why: reason ?? "" };
        const why = firstLine(run.failureMessages[0] ?? "");
        if (reason && !needed.has(reason)) return { test, outcome: "unneeded", why };
        return {
          test,
          outcome: /^(Assertion)?Error: expected /.test(why) ? "proven" : "unproven",
          why,
        };
      }),
    );
  });
}

const firstLine = (text: string) => text.trim().split("\n")[0]!;

/** Runs the test files of `root` on a copy of the project as it was at `base`. */
function runOnOldCode(
  root: string,
  base: string,
  names: string[],
  git: (...args: string[]) => string,
) {
  const folder = realpathSync(mkdtempSync(path.join(tmpdir(), "fail-first-")));
  const old = path.join(folder, "project");
  const report = path.join(folder, "report.json");
  try {
    git("worktree", "add", "--quiet", "--detach", old, base);
    rmSync(path.join(old, "tests"), { recursive: true, force: true });
    cpSync(path.join(root, "tests"), path.join(old, "tests"), { recursive: true });
    symlinkSync(realpathSync(path.join(root, "node_modules")), path.join(old, "node_modules"));
    const vitest = path.join(old, "node_modules/vitest/vitest.mjs");
    const flags = ["--project=unit", "--includeTaskLocation", "--reporter=json"];
    const run = spawnSync(
      process.execPath,
      [vitest, "run", ...flags, `--outputFile=${report}`, ...names],
      { cwd: old, encoding: "utf8" },
    );
    if (!existsSync(report)) throw new Error(`Vitest didn't run:\n${run.stdout}${run.stderr}`);
    const { testResults } = JSON.parse(readFileSync(report, "utf8")) as { testResults: RanFile[] };
    return new Map(testResults.map((file) => [path.relative(old, file.name), file]));
  } finally {
    git("worktree", "remove", "--force", old);
    rmSync(folder, { recursive: true, force: true });
  }
}

function main() {
  const base =
    process.argv[2] ??
    execFileSync("git", ["merge-base", "origin/main", "HEAD"], { encoding: "utf8" }).trim();
  const results = checkTests(process.cwd(), base);
  const text = Object.entries(headings).flatMap(([outcome, heading]) => {
    const found = results.filter((result) => result.outcome === outcome);
    const list = found.map(({ test, why }) => `- ${test}${why && `\n  ${why}`}`);
    return found.length ? [`${heading}:`, "", ...list, ""] : [];
  });
  if (text.length === 0) text.push("No unit test is new or edited.");
  const refused = results.some(({ outcome }) => REFUSED.includes(outcome));
  if (refused) text.push('What to do is in docs/conventions.md, under "Tests that fail first".');
  console.log(text.join("\n"));
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `## Tests that fail first\n\n${text.join("\n")}\n`,
    );
  if (refused) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
