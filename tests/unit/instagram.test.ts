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

const reel = (id: string, media_type = "VIDEO") => ({
  id,
  media_type,
  permalink: `https://www.instagram.com/reel/${id}`,
  timestamp: "2026-12-01T10:00:00+0000",
});

test("reads reels and keeps what came through when some results are refused", async () => {
  const send = async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/me/media"))
      return Response.json({ data: [reel("1"), reel("2", "IMAGE"), reel("3")] });
    const metric = url.searchParams.get("metric");
    if (metric === "views") return Response.json({ data: [{ values: [{ value: 120 }] }] });
    if (metric === "reach") return Response.json({ data: [{ total_value: { value: 80 } }] });
    return new Response("refused", { status: 400 });
  };
  const reels = await liveInstagram({ ...config, fetch: send as typeof fetch }).recentReels(
    "t",
    20,
  );
  expect(reels.map((r) => r.id)).toEqual(["1", "3"]);
  expect(reels[0]).toMatchObject({ caption: undefined, results: { views: 120, reach: 80 } });
  expect(reels[0]!.postedAt.toISOString()).toBe("2026-12-01T10:00:00.000Z");
});

test("reads further pages only until it has enough", async () => {
  const pages: string[] = [];
  const send = async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (!url.pathname.endsWith("/me/media")) return new Response("", { status: 400 });
    const after = url.searchParams.get("after") ?? "0";
    pages.push(after);
    return Response.json({
      data: [reel(`${after}a`), reel(`${after}b`)],
      paging: { next: "https://next", cursors: { after: String(Number(after) + 1) } },
    });
  };
  const reels = await liveInstagram({ ...config, fetch: send as typeof fetch }).recentReels("t", 3);
  expect(reels).toHaveLength(3);
  expect(pages).toEqual(["0", "1"]);
});

test("a slow Instagram is given up on, and what it did send is kept", async () => {
  const send = async (input: string | URL | Request, init?: RequestInit) => {
    if (new URL(String(input)).pathname.endsWith("/me/media"))
      return Response.json({ data: [reel("1"), reel("2")] });
    return new Promise<Response>((_, reject) =>
      init!.signal!.aborted
        ? reject(new Error("gave up"))
        : init!.signal!.addEventListener("abort", () => reject(new Error("gave up"))),
    );
  };
  const instagram = liveInstagram({ ...config, fetch: send as typeof fetch, readingMs: 50 });
  expect((await instagram.recentReels("t", 20)).map((r) => r.results)).toEqual([{}, {}]);
});
