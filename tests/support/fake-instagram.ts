import type { Instagram } from "@/server/instagram/types";

/** Newest first. */
export const PAST_REELS = [
  { caption: "Three desk habits I dropped this year", views: 48_200, saved: 910 },
  { caption: "How I plan a week in ten minutes", views: 21_400, saved: 640 },
  { caption: "My camera setup for talking videos", views: 9_800, saved: 120 },
].map(({ caption, ...results }, i) => ({
  id: `fake-${i + 1}`,
  postedAt: new Date(Date.UTC(2026, 10, 20 - i)),
  caption,
  results,
}));

/** Stands in for Instagram in tests. The app can't reach it. */
export const fakeInstagram: Pick<Instagram, "recentReels"> = {
  recentReels: async (_account, limit) => ({
    reels: PAST_REELS.slice(0, limit),
    listedAll: true,
    refused: [],
    problem: null,
  }),
};
