import { expect, test } from "vitest";
import { reviewResult } from "../../.github/scripts/agent-approval.mjs";

const sha = "a".repeat(40);
const comment = (result: string, commit = sha, author_association = "OWNER") => ({
  author_association,
  body: `<!-- agent-review:${result}:${commit} -->\nLooks good`,
});

test("approval counts only for the commit that was reviewed", () => {
  expect(reviewResult([comment("approved")], sha)).toBe("approved");
  expect(reviewResult([comment("approved", "b".repeat(40))], sha)).toBeUndefined();
  expect(reviewResult([], sha)).toBeUndefined();
});

test("the latest result wins", () => {
  expect(reviewResult([comment("approved"), comment("blocking")], sha)).toBe("blocking");
  expect(reviewResult([comment("blocking"), comment("approved")], sha)).toBe("approved");
});

test("strangers can't approve, and neither can quoting a result", () => {
  expect(reviewResult([comment("approved", sha, "NONE")], sha)).toBeUndefined();
  const quoted = { author_association: "OWNER", body: `> ${comment("approved").body}` };
  expect(reviewResult([quoted], sha)).toBeUndefined();
});
