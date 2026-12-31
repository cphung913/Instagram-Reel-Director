import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { COVERS, covers } from "@/components/covers";

test("neighbours never share a colour, even with the same ID sum", () => {
  const colours = covers(["ab", "ba", "ab", "ab", "zz"]);
  for (const [i, colour] of colours.entries()) expect(colour).not.toBe(colours[i + 1]);
});

test("a colour stays when the list grows", () => {
  expect(covers(["a", "b", "c"]).slice(0, 2)).toEqual(covers(["a", "b"]));
  expect(covers(["c"])).toEqual(covers(["a", "b", "c"]).slice(2));
});

const css = readFileSync("src/app/globals.css", "utf8");

/** Contrast of white text on a colour, as WCAG counts it. */
function againstWhite(hex: string) {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const value = parseInt(hex.slice(at, at + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
}

// The accessibility checks in the browser tests can't judge text on a gradient.
test("white text is readable on every cover and on the main button", () => {
  const covered = [...css.matchAll(/\.cover-\d \{\s*background: ([^;]+);/g)].map(
    ([, value]) => value!,
  );
  expect(covered).toHaveLength(COVERS);
  const button = css.match(/--hot: ([^;]+);/)![1]!;
  for (const gradient of [...covered, button])
    for (const [stop] of gradient.matchAll(/#[0-9a-f]{6}/g))
      expect(againstWhite(stop), stop).toBeGreaterThanOrEqual(4.5);
});
