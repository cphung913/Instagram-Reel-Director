import { UserError } from "@/server/errors";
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

  async writeScript(_context, { hook }) {
    return {
      title: hook,
      parts: [
        {
          words: hook,
          shot: "Talk to camera at your desk",
          framing: "Head and shoulders",
          targetSeconds: 4,
        },
        {
          words: "Here is what changed.",
          shot: "Show your notebook",
          framing: "Close-up",
          targetSeconds: 6,
        },
        { words: "", shot: "Close the laptop", framing: "Wide, from the side", targetSeconds: 3 },
      ],
    };
  },

  async rewritePart(_context, { parts }, index, request) {
    // Leaves tests time to do something else meanwhile.
    if (request.startsWith("slow")) await new Promise((resolve) => setTimeout(resolve, 3000));
    if (request.endsWith("fail")) throw new UserError("Claude didn't answer. Please try again.");
    return { ...parts[index]!, words: `Rewritten: ${request || "simpler"}` };
  },
};
