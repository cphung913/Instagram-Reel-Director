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

/**
 * Failures that say a new function or constant isn't there yet, not that it does the wrong thing.
 * Vitest cuts long messages, but the name it gives to an import comes early.
 */
const MISSING =
  /__vite_ssr_import_|is not (a function|a constructor|defined|iterable)|properties of undefined|expected undefined to be defined/;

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
  // Formatting adds and removes a comma or semicolon at the end of a list or block.
  const plain = (node: ts.Node) =>
    words(node)
      .join(" ")
      .replace(/ [,;](?= [)\]}])/g, "");
  const reasonsAbove = (node: ts.Node) =>
    (ts.getLeadingCommentRanges(text, node.getFullStart()) ?? []).flatMap(
      ({ pos, end }) => /^\/\/ Passes before: *(\S.*)/.exec(text.slice(pos, end))?.[1] ?? [],
    );
  // `test` and `it`, and what a file makes from them with `test.extend`.
  const own = [...text.matchAll(/\bconst (\w+) = (?:test|it)\.extend\b/g)].map(([, name]) => name);
  const isTest = new RegExp(`^(${["test", "it", ...own].join("|")})\\b(?!\\.extend\\b)`);
  const lists = new Map<string, ts.Expression>();
  function rowsOf(table: ts.Expression): string[] | undefined {
    if (ts.isIdentifier(table)) {
      const list = lists.get(table.text);
      return list && !ts.isIdentifier(list) ? rowsOf(list) : undefined;
    }
    if (ts.isAsExpression(table) || ts.isSatisfiesExpression(table))
      return rowsOf(table.expression);
    return ts.isArrayLiteralExpression(table) ? table.elements.map(plain) : undefined;
  }
  const tests: Written[] = [];
  function visit(node: ts.Node, reasons: string[]) {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer)
      lists.set(node.name.text, node.initializer);
    if (ts.isStatement(node)) reasons = [...reasons, ...reasonsAbove(node)];
    if (ts.isCallExpression(node) && isTest.test(node.expression.getText(file))) {
      const [title, ...rest] = node.arguments;
      const table = ts.isCallExpression(node.expression) ? node.expression.arguments[0] : undefined;
      const rows = table && rowsOf(table);
      tests.push({
        start: node.getStart(file),
        end: node.getEnd(),
        title: title && ts.isStringLiteralLike(title) ? title.text : "a test",
        body: [...rest.map(plain), table && !rows ? plain(table) : ""].join(),
        rows,
        reasons,
      });
      return;
    }
    ts.forEachChild(node, (child) => visit(child, reasons));
  }
  visit(file, file.statements[0] ? reasonsAbove(file.statements[0]) : []);
  return { file, tests };
}

/** The old version of each test that kept its body, also under a new name or in another file. */
function match(before: (Written & { name: string })[], now: { name: string; tests: Written[] }[]) {
  const left = new Set(before);
  const found = new Map<Written, Written>();
  const titles = new Set(now.flatMap(({ name, tests }) => tests.map((t) => `${name} ${t.title}`)));
  const isGone = (old: Written & { name: string }) => !titles.has(`${old.name} ${old.title}`);
  const passes: ((old: Written & { name: string }, test: Written, name: string) => boolean)[] = [
    (old, test, name) => old.name === name && old.title === test.title,
    (old, _, name) => old.name === name && isGone(old),
    isGone,
  ];
  for (const fits of passes)
    for (const { name, tests } of now)
      for (const test of tests) {
        if (found.has(test)) continue;
        const old = [...left].find((old) => old.body === test.body && fits(old, test, name));
        if (!old) continue;
        found.set(test, old);
        left.delete(old);
      }
  return found;
}

/** What each new or edited unit test in `root` does on the code of the commit `base`. */
export function checkTests(root: string, base: string): Result[] {
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const lines = (text: string) => text.split("\n").filter(Boolean);

  const before = lines(git("ls-tree", "-r", "--name-only", base, "tests"))
    .filter((name) => name.endsWith(".test.ts"))
    .flatMap((name) =>
      readTests(name, git("show", `${base}:${name}`)).tests.map((test) => ({ ...test, name })),
    );
  const oldReasons = new Set(before.flatMap((test) => test.reasons));
  const now = globSync("tests/**/*.test.ts", { cwd: root })
    .sort()
    .map((name) => ({ name, ...readTests(name, readFileSync(path.join(root, name), "utf8")) }));
  const oldVersions = match(before, now);
  const changed = now
    .filter(({ name }) => name.startsWith("tests/unit/"))
    .map(({ name, file, tests }) => {
      const edited = tests.flatMap((test) => {
        const old = oldVersions.get(test);
        const isNew = (row: string) => !old?.rows?.includes(row);
        if (old && !test.rows?.some(isNew)) return [];
        const reason = test.reasons.findLast((text) => !oldReasons.has(text));
        return [{ ...test, isNew, reason, staleReason: !reason && test.reasons.length > 0 }];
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
      const expected = wantsNewFile(message) || MISSING.test(message);
      return edited.map(({ title, reason }): Result => ({
        test: `${name} > ${title}`,
        outcome: expected ? "unproven" : reason ? "allowed" : "broken",
        why: expected
          ? `It needs code that this change adds. ${firstLine(message)}`
          : (reason ?? firstLine(message)),
      }));
    }
    const checked = edited.map((test) => {
      const runs = result.assertionResults.filter(({ location }) => {
        const at = file.getPositionOfLineAndCharacter(location.line - 1, location.column - 1);
        return test.start <= at && at < test.end;
      });
      const { title, rows, isNew, reason, staleReason } = test;
      return {
        title,
        reason,
        staleReason,
        runs: runs.length === rows?.length ? runs.filter((_, i) => isNew(rows[i]!)) : runs,
      };
    });
    // A reason above a group is needed as long as one test in the group passes.
    const needed = new Set(
      checked
        .filter(({ runs }) => runs.length === 0 || runs.some(({ status }) => status === "passed"))
        .map(({ reason }) => reason),
    );
    return checked.flatMap(({ title, runs, reason, staleReason }): Result[] => {
      if (runs.length === 0) {
        const outcome = reason ? "allowed" : "broken";
        return [{ test: `${name} > ${title}`, outcome, why: reason ?? "Vitest didn't run it." }];
      }
      return runs.map((run): Result => {
        const test = `${name} > ${run.fullName}`;
        if (run.status === "passed") {
          if (reason) return { test, outcome: "allowed", why: reason };
          const why = staleReason ? 'Its "Passes before" reason is from an earlier change.' : "";
          return { test, outcome: "passed", why };
        }
        // Lint bans skipped tests, so what didn't run had a setup that failed.
        if (run.status !== "failed")
          return { test, outcome: "unproven", why: "Its setup failed, so it didn't run." };
        const why = firstLine(run.failureMessages[0] ?? "");
        if (reason && !needed.has(reason)) return { test, outcome: "unneeded", why };
        const proven = /^(Assertion)?Error: expected /.test(why) && !MISSING.test(why);
        return { test, outcome: proven ? "proven" : "unproven", why };
      });
    });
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
