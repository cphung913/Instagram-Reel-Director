import type { Instagram } from "./types";

/** Stands in for Instagram in development and tests. Signs straight in. */
export function fakeInstagram(appUrl: string): Instagram {
  return {
    authorizeUrl: (state) =>
      `${appUrl}/api/auth/instagram/callback?${new URLSearchParams({ code: "fake", state })}`,
    // Each code is its own account, so tests can sign in as different people.
    async signIn(code) {
      return {
        id: code,
        username: "demo.creator",
        accessToken: "fake-token",
        expiresAt: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000),
      };
    },
    async recentReels(_token, limit) {
      return [
        { caption: "Three desk habits I dropped this year", views: 48_200, saved: 910 },
        { caption: "How I plan a week in ten minutes", views: 21_400, saved: 640 },
        { caption: "My camera setup for talking videos", views: 9_800, saved: 120 },
      ]
        .slice(0, limit)
        .map(({ caption, ...results }, i) => ({
          id: `fake-${i + 1}`,
          postedAt: new Date(Date.UTC(2026, 10, 20 - i)),
          caption,
          results,
        }));
    },
  };
}
