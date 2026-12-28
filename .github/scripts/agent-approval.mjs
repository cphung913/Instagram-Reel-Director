// Sets the "Agent approval" status of a pull request's latest commit from the reviewer's
// comments. The review itself runs in the Claude app. See .github/review/README.md.
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const TRUSTED = ["OWNER", "MEMBER", "COLLABORATOR"];
const RESULT = /^<!-- agent-review:(approved|blocking):([0-9a-f]{40}) -->/;

/** The status for a commit, from comments in the order they were written. */
export function approvalStatus(comments, sha) {
  const result = comments
    .filter((comment) => TRUSTED.includes(comment.author_association))
    .map((comment) => comment.body.match(RESULT))
    .filter((match) => match?.[2] === sha)
    .at(-1)?.[1];
  if (result === "approved")
    return { state: "success", description: "An agent reviewer approved this commit" };
  if (result === "blocking")
    return { state: "failure", description: "The agent reviewer found problems to fix first" };
  return { state: "pending", description: "Waiting for an agent reviewer to approve this commit" };
}

const api = (...args) =>
  JSON.parse(
    execFileSync("gh", ["api", ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }),
  );

function main() {
  const { GITHUB_REPOSITORY, PR } = process.env;
  const repo = `repos/${GITHUB_REPOSITORY}`;
  const { sha } = api(`${repo}/pulls/${PR}`).head;
  const pages = api(`${repo}/issues/${PR}/comments?per_page=100`, "--paginate", "--slurp");
  const { state, description } = approvalStatus(pages.flat(), sha);
  const status = { state, description, context: "Agent approval" };
  api(
    `${repo}/statuses/${sha}`,
    ...Object.entries(status).flatMap(([k, v]) => ["-f", `${k}=${v}`]),
  );
  console.log(`${sha}: ${state}. ${description}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
