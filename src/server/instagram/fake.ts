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
  };
}
