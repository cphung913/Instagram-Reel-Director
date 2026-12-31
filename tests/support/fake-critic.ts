import type { Critic, Critique } from "@/server/critic/types";

export const critique: Critique = {
  summary: "Clear and warm. Start talking sooner.",
  heard: "Here is what changed.",
  notes: [
    { area: "framing", verdict: "good", at: null, seen: "Your face fills the top half.", fix: "" },
    {
      area: "hook",
      verdict: "redo",
      at: 1.5,
      seen: "You look for the button before you speak.",
      fix: "Start on your first word.",
    },
  ],
};

/** Stands in for Gemini in tests. The app can't reach it. */
export const fakeCritic: Critic = { watch: async () => critique };
