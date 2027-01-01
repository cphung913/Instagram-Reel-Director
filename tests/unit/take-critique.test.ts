import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { TakeCritique } from "@/components/take-critique";
import type { Note } from "@/server/critic/types";

const note = (area: Note["area"], verdict: Note["verdict"], fix = ""): Note => ({
  ...{ area, verdict, fix },
  at: null,
  seen: "Seen.",
});
const shown = (...notes: Note[]) =>
  renderToStaticMarkup(
    createElement(TakeCritique, { critique: { summary: "", heard: "", notes }, number: 1 }),
  );

test("a note that asks for a change without saying how admits it", () => {
  const missing = "didn&#x27;t say how";
  expect(shown(note("hook", "redo"))).toContain(missing);
  expect(shown(note("hook", "improve"))).toContain(missing);
  const fine = shown(note("hook", "redo", "Start sooner."), note("energy", "good"));
  expect(fine).toContain("Try this: Start sooner.");
  expect(fine).not.toContain(missing);
});

// Passes before: the badges and the order came without a test.
test("the badge follows the worst verdict, and what matters most comes first", () => {
  const mixed = shown(
    note("lighting", "good"),
    note("framing", "unclear"),
    note("energy", "improve", "Smile."),
    note("hook", "redo", "Start sooner."),
  );
  expect(mixed).toContain("Worth another take");
  expect(mixed).not.toContain("AI would keep this take");
  expect(mixed).toMatch(/Hook:.*Energy:.*Lighting:.*Framing:/);
  const kept = shown(note("energy", "improve", "Smile."), note("framing", "unclear"));
  expect(kept).toContain("AI would keep this take");
  expect(kept).not.toContain("Worth another take");
  const unjudged = shown(note("framing", "unclear"));
  expect(unjudged).toContain("judge this take");
  expect(unjudged).not.toContain("AI would keep this take");
});
