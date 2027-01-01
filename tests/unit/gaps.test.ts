import { expect, test } from "vitest";
import { findGaps } from "@/gaps";

test.each([
  ["I lost [number] clients in [year].", ["[number]", "[year]"]],
  ["Ask [client\nname] first", ["[client\nname]"]],
  ["[number] of them, yes [number]", ["[number]"]],
  ["Nothing to fill in", []],
  ["An empty [] or [ ] or a lone [ says nothing", []],
  ["", []],
])("the gaps in %j", (text, gaps) => {
  expect(findGaps([text])).toEqual(gaps);
});

test("gaps are found in everything a part says to do", () => {
  expect(findGaps(["Hi", "Show [product]", "At [place]"])).toEqual(["[product]", "[place]"]);
});
