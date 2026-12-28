// Passes once an agent reviewer's comment approves this exact commit. The review itself runs
// from the Claude app. See .github/review/README.md.
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const TRUSTED = ["OWNER", "MEMBER", "COLLABORATOR"];
const RESULT = /^<!-- agent-review:(approved|blocking):([0-9a-f]{40}) -->/;

/** The latest result for a commit, from comments in the order they were written. */
export function reviewResult(comments, sha) {
  return comments
    .filter((comment) => TRUSTED.includes(comment.author_association))
    .map((comment) => comment.body.match(RESULT))
    .filter((match) => match?.[2] === sha)
    .at(-1)?.[1];
}

function main() {
  const { GITHUB_REPOSITORY, PR, SHA } = process.env;
  const comments = `repos/${GITHUB_REPOSITORY}/issues/${PR}/comments?per_page=100`;
  const pages = execFileSync("gh", ["api", comments, "--paginate", "--slurp"], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  const result = reviewResult(JSON.parse(pages).flat(), SHA);
  if (result === "approved") return console.log(`An agent reviewer approved ${SHA}.`);
  const reason =
    result === "blocking"
      ? "The agent review found blocking problems. See its comment."
      : `Waiting for an agent review of ${SHA}. Ask for one in the Claude app.`;
  console.log(`::error title=Not approved yet::${reason}`);
  process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
