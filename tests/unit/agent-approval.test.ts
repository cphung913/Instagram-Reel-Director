import { expect, test } from "vitest";
import { approvalStatus } from "../../.github/scripts/agent-approval.mjs";

const sha = "a".repeat(40);
const comment = (result: string, commit = sha, author_association = "OWNER") => ({
  author_association,
  body: `<!-- agent-review:${result}:${commit} -->\nLooks good`,
});
const state = (comments: ReturnType<typeof comment>[]) => approvalStatus(comments, sha).state;

test("approval counts only for the commit that was reviewed", () => {
  expect(state([comment("approved")])).toBe("success");
  expect(state([comment("approved", "b".repeat(40))])).toBe("pending");
  expect(state([])).toBe("pending");
});

test("the latest result wins", () => {
  expect(state([comment("approved"), comment("blocking")])).toBe("failure");
  expect(state([comment("blocking"), comment("approved")])).toBe("success");
});

test("strangers can't approve, and neither can quoting a result", () => {
  expect(state([comment("approved", sha, "NONE")])).toBe("pending");
  const quoted = { author_association: "OWNER", body: `> ${comment("approved").body}` };
  expect(state([quoted])).toBe("pending");
});
