import type { Writer } from "./types";

/** Stands in for Claude in development and tests: instant, free and predictable. */
export const fakeWriter: Writer = {
  async draftProfile(pastReels) {
    return {
      topics: pastReels.length ? "desk habits, weekly planning, camera setup" : "",
      audience: "People who work from home",
      style: "Calm and practical, opens with a mistake",
    };
  },

  async suggestIdeas({ decidedIdeas, undecidedHooks }, count) {
    const used = decidedIdeas.length + undecidedHooks.length;
    const accepted = decidedIdeas.filter((idea) => idea.accepted);
    return {
      tasteSummary: accepted.length ? `Liked: ${accepted.map((idea) => idea.hook).join("; ")}` : "",
      ideas: Array.from({ length: count }, (_, i) => ({
        hook: `Sample hook number ${used + i + 1}`,
        fit: accepted.length
          ? `Close to "${accepted[0]!.hook}", which you accepted.`
          : "Your planning reels are saved most.",
      })),
    };
  },
};
