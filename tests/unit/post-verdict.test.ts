import { expect, test } from "vitest";
import { readVerdict, render } from "../../.github/scripts/post-verdict.mjs";

test("a clean review says nothing blocks", () => {
  const verdict = readVerdict('{"summary":"Looks right.","blocking":[]}');
  expect(render("security", "abc", verdict)).toContain("(security): nothing blocking");
});

test("blocking problems are listed with their place", () => {
  const verdict = readVerdict(
    '{"summary":"One bug.","blocking":[{"file":"a.ts","line":3,"problem":"Drops the last item"}]}',
  );
  const text = render("correctness", "abc", verdict);
  expect(text).toContain("1 blocking problem");
  expect(text).toContain("`a.ts:3` Drops the last item");
});

test.each(["", "{}", "null", "not json", '{"summary":"x","blocking":[null]}'])(
  "a missing or broken answer is not treated as a pass: %s",
  (output) => {
    const verdict = readVerdict(output);
    expect(verdict).toBeNull();
    expect(render("security", "abc", verdict)).toContain("no verdict");
  },
);
