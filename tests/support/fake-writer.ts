import type { Writer } from "@/server/writer/types";

/** Stands in for Gemini in tests: instant, free and predictable. The app can't reach it. */
export const fakeWriter: Writer = {
  async draftProfile(pastReels) {
    return {
      topics: pastReels.length ? "desk habits, weekly planning, camera setup" : "",
      audience: "People who work from home",
      style: "Calm and practical, opens with a mistake",
    };
  },

  async suggestIdeas({ decidedIdeas, undecidedIdeas }, count) {
    const used = decidedIdeas.length + undecidedIdeas.length;
    const accepted = decidedIdeas.filter((idea) => idea.accepted);
    return {
      tasteSummary: accepted.length
        ? `Liked: ${accepted.map((idea) => idea.hook || idea.about).join("; ")}`
        : "",
      ideas: Array.from({ length: count }, (_, i) => ({
        hook: `Sample hook number ${used + i + 1}`,
        about: `Sample story number ${used + i + 1}`,
        fit: accepted.length
          ? `Close to "${accepted[0]!.hook || accepted[0]!.about}", which you accepted.`
          : "Your planning reels are saved most.",
      })),
    };
  },

  async writeScript(_context, { hook, about }) {
    return {
      title: hook || about,
      parts: [
        {
          words: hook || about,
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
    return { ...parts[index]!, words: `Rewritten: ${request || "simpler"}` };
  },
};
