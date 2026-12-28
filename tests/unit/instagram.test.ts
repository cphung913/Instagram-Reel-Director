import { expect, test, vi } from "vitest";
import { liveInstagram } from "@/server/instagram/live";

const config = { appId: "app", appSecret: "hush", appUrl: "https://reels.example" };

function answering(answers: Record<string, unknown>) {
  const send = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const { pathname } = new URL(String(input));
    return pathname in answers
      ? Response.json(answers[pathname])
      : new Response(`no ${init?.method}`, { status: 400 });
  });
  return { send, instagram: liveInstagram({ ...config, fetch: send as typeof fetch }) };
}

const long = { "/access_token": { access_token: "long", token_type: "bearer", expires_in: 3600 } };
const me = { "/v26.0/me": { user_id: "178", username: "creator" } };

test("sends people to Instagram with the state and exact callback address", () => {
  const url = new URL(liveInstagram(config).authorizeUrl("state-1"));
  expect(url.origin + url.pathname).toBe("https://www.instagram.com/oauth/authorize");
  expect(Object.fromEntries(url.searchParams)).toMatchObject({
    client_id: "app",
    state: "state-1",
    redirect_uri: "https://reels.example/api/auth/instagram/callback",
  });
});

test.each([
  ["wrapped, as documented", { data: [{ access_token: "short", user_id: "1" }] }],
  ["unwrapped", { access_token: "short", user_id: 1 }],
])("signs in when the token answer is %s", async (_name, answer) => {
  const { send, instagram } = answering({ "/oauth/access_token": answer, ...long, ...me });
  const account = await instagram.signIn("code-1");
  expect(account).toMatchObject({ id: "178", username: "creator", accessToken: "long" });
  expect(account.expiresAt.getTime()).toBeGreaterThan(Date.now() + 3_500_000);
  expect(String(send.mock.calls[0]![1]!.body)).toContain("code=code-1");
  expect(String(send.mock.calls[1]![0])).toContain("access_token=short");
});

test("the account answer may be wrapped, but its ID must be exact", async () => {
  const signIn = (answer: unknown) =>
    answering({
      "/oauth/access_token": { access_token: "short" },
      ...long,
      "/v26.0/me": answer,
    }).instagram.signIn("code");
  const wrapped = { data: [{ user_id: "17841400000000001", username: "creator" }] };
  expect(await signIn(wrapped)).toMatchObject({ id: "17841400000000001" });
  await expect(signIn({ user_id: 178, username: "creator" })).rejects.toThrow("Unexpected answer");
});

test("errors never carry the token or app secret", async () => {
  const { instagram } = answering({ "/oauth/access_token": { access_token: "short" } });
  const error = await instagram.signIn("code").catch((e: Error) => e);
  expect(String(error)).toContain("Instagram said 400 (/access_token)");
  expect(String(error)).not.toMatch(/short|hush/);
});

test("an unexpected answer and no answer are both reported", async () => {
  await expect(answering({ "/oauth/access_token": [] }).instagram.signIn("c")).rejects.toThrow(
    "Unexpected answer",
  );
  const down = liveInstagram({ ...config, fetch: () => Promise.reject(new Error("offline")) });
  await expect(down.signIn("c")).rejects.toThrow("did not answer");
});
