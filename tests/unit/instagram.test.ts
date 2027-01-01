import { expect, test, vi } from "vitest";
import { liveInstagram } from "@/server/instagram/live";
import { logError } from "@/server/log";

const config = {
  appId: "app",
  appSecret: "hush",
  loginConfigId: "login",
  appUrl: "https://reels.example",
};

function answering(answers: Record<string, unknown>) {
  const send = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const { pathname } = new URL(String(input));
    return pathname in answers
      ? Response.json(answers[pathname])
      : new Response(`no ${init?.method}`, { status: 400 });
  });
  return { send, instagram: liveInstagram({ ...config, fetch: send }) };
}

const TOKEN = "/v26.0/oauth/access_token";
const SHARED = "/v26.0/me/assigned_instagram_accounts";
const creator = { id: "17841400000000001", username: "creator" };

test("sends people to Meta with the state, saved login and exact callback address", () => {
  const address = (popup: boolean) =>
    new URL(liveInstagram(config).authorizeUrl("state-1", { popup }));
  const url = address(true);
  expect(url.origin + url.pathname).toBe("https://www.facebook.com/dialog/oauth");
  expect(Object.fromEntries(url.searchParams)).toEqual({
    client_id: "app",
    config_id: "login",
    display: "popup",
    prompt: "login",
    redirect_uri: "https://reels.example/api/auth/instagram/callback",
    response_type: "code",
    state: "state-1",
  });
  expect(address(false).searchParams.has("display")).toBe(false);
});

test("signs in with every account that was shared", async () => {
  const { send, instagram } = answering({
    [TOKEN]: { access_token: "long", token_type: "bearer", expires_in: 3600 },
    [SHARED]: { data: [creator, { id: "2", username: "other" }] },
  });
  const accounts = await instagram.signIn("code-1");
  expect(accounts).toMatchObject([
    { ...creator, accessToken: "long" },
    { id: "2", username: "other", accessToken: "long" },
  ]);
  expect(accounts[0]!.expiresAt!.getTime()).toBeGreaterThan(Date.now() + 3_500_000);
  const asked = new URL(String(send.mock.calls[0]![0]));
  expect(asked.origin).toBe("https://graph.facebook.com");
  expect(Object.fromEntries(asked.searchParams)).toEqual({
    client_id: "app",
    client_secret: "hush",
    code: "code-1",
    redirect_uri: "https://reels.example/api/auth/instagram/callback",
  });
  expect(String(send.mock.calls[1]![0])).toContain("access_token=long");
});

test("a token without an end date has none", async () => {
  const { instagram } = answering({
    [TOKEN]: { access_token: "long" },
    [SHARED]: { data: [creator] },
  });
  expect((await instagram.signIn("code"))[0]!.expiresAt).toBeNull();
});

test("an account ID must be exact", async () => {
  const { instagram } = answering({
    [TOKEN]: { access_token: "long" },
    [SHARED]: { data: [{ id: 178, username: "creator" }] },
  });
  await expect(instagram.signIn("code")).rejects.toThrow("Unexpected answer");
});

test("errors never carry the token or app secret", async () => {
  const { instagram } = answering({ [TOKEN]: { access_token: "long" } });
  const error = await instagram.signIn("code").catch((e: Error) => e);
  expect(String(error)).toContain(`Instagram said 400 (${SHARED})`);
  expect(String(error)).not.toMatch(/long|hush/);
});

test("an unexpected answer and no answer are both reported", async () => {
  await expect(answering({ [TOKEN]: [] }).instagram.signIn("c")).rejects.toThrow(
    "Unexpected answer",
  );
  const down = liveInstagram({ ...config, fetch: () => Promise.reject(new Error("offline")) });
  await expect(down.signIn("c")).rejects.toThrow("did not answer");
});

const account = { id: "178", accessToken: "t" };
const reel = (id: string, media_type = "VIDEO") => ({
  id,
  media_type,
  permalink: `https://www.instagram.com/reel/${id}`,
  timestamp: "2026-12-01T10:00:00+0000",
});

test("reads reels and keeps what came through when some results are refused", async () => {
  const send = async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/178/media"))
      return Response.json({ data: [reel("1"), reel("2", "IMAGE"), reel("3")] });
    const metric = url.searchParams.get("metric");
    if (metric === "views") return Response.json({ data: [{ values: [{ value: 120 }] }] });
    if (metric === "reach") return Response.json({ data: [{ total_value: { value: 80 } }] });
    return new Response("refused", { status: 400 });
  };
  const { reels, refused } = await liveInstagram({
    ...config,
    fetch: send,
  }).recentReels(account, 20);
  expect(reels.map((r) => r.id)).toEqual(["1", "3"]);
  expect(reels[0]).toMatchObject({ caption: undefined, results: { views: 120, reach: 80 } });
  expect(refused).toEqual([
    "captions",
    "likes",
    "comments",
    "shares",
    "saves",
    "average watch time",
    "skip rate",
  ]);
  expect(reels[0]!.postedAt.toISOString()).toBe("2026-12-01T10:00:00.000Z");
});

test("a reel without a caption isn't a refusal", async () => {
  const send = async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/178/media")) return Response.json({ data: [reel("1")] });
    return Response.json(
      url.searchParams.has("metric") ? { data: [{ values: [{ value: 0 }] }] } : { id: "1" },
    );
  };
  const instagram = liveInstagram({ ...config, fetch: send });
  const { reels, refused } = await instagram.recentReels(account, 20);
  expect(reels[0]).toMatchObject({ caption: undefined, results: { views: 0 } });
  expect(refused).toEqual([]);
});

test("reads further pages only until it has enough", async () => {
  const pages: string[] = [];
  const send = async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (!url.pathname.endsWith("/178/media")) return new Response("", { status: 400 });
    const after = url.searchParams.get("after") ?? "0";
    pages.push(after);
    return Response.json({
      data: [reel(`${after}a`), reel(`${after}b`)],
      paging: { next: "https://next", cursors: { after: String(Number(after) + 1) } },
    });
  };
  const { reels, listedAll } = await liveInstagram({ ...config, fetch: send }).recentReels(
    account,
    3,
  );
  expect(listedAll).toBe(false);
  expect(reels).toHaveLength(3);
  expect(pages).toEqual(["0", "1"]);
});

test("a slow Instagram is given up on, and what it did send is kept", async () => {
  const send = async (input: string | URL | Request, init?: RequestInit) => {
    if (new URL(String(input)).pathname.endsWith("/178/media"))
      return Response.json({ data: [reel("1"), reel("2")] });
    return new Promise<Response>((_, reject) =>
      init!.signal!.aborted
        ? reject(new Error("gave up"))
        : init!.signal!.addEventListener("abort", () => reject(new Error("gave up"))),
    );
  };
  const instagram = liveInstagram({ ...config, fetch: send, readingMs: 50 });
  const { reels, refused } = await instagram.recentReels(account, 20);
  expect(reels.map((r) => r.results)).toEqual([{}, {}]);
  expect(refused).toContain("captions");
});

const refusing = (error: object, status = 400) =>
  liveInstagram({ ...config, fetch: async () => Response.json({ error }, { status }) });

// The sign-in messages are Meta's wording as other developers report it.
test.each([
  ["secret", { message: "Error validating client secret.", code: 1 }, 400],
  ["redirect", { message: "Error validating verification code.", code: 100, error_subcode: 36008 }],
  ["redirect", { message: "Please make sure your redirect_uri is identical", code: 100 }],
  ["expired", { message: "This authorization code has been used.", code: 100 }],
  ["access", { message: "Error validating access token", code: 190 }],
  ["permission", { message: "Permission denied", code: 10 }],
  ["limit", { message: "Application request limit reached", code: 4 }],
  ["busy", { message: "Service temporarily unavailable", code: 2 }],
  ["busy", { message: "Oops" }, 503],
  ["unknown", { message: "Invalid parameter", code: 100 }],
] as const)("a refusal is told apart: %s %j", async (reason, error, status = 400) => {
  const thrown = await refusing(error, status)
    .signIn("code-1")
    .catch((e: Error) => e);
  expect(thrown).toMatchObject({ reason });
});

test("no answer at all is Instagram being busy", async () => {
  const down = liveInstagram({ ...config, fetch: () => Promise.reject(new Error("offline")) });
  await expect(down.signIn("c")).rejects.toMatchObject({ reason: "busy" });
});

test("what Meta said is logged, without the secret, code or a token it repeats", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const token = "EAAB".padEnd(60, "x1");
  const message = `Bad secret hush for code-1\nfake line, malformed ${token}`;
  logError(
    "Failed",
    await refusing({ message, code: 1 })
      .signIn("code-1")
      .catch((e: Error) => e),
  );
  const logged = String(log.mock.lastCall![1]);
  expect(logged).toContain(
    "Meta: Bad secret [hidden] for [hidden] fake line, malformed [hidden] (code 1, subcode none)",
  );
  expect(logged).not.toMatch(/hush|code-1|EAAB/);
});

test("the reason details were refused is passed on, a limit before anything else", async () => {
  const send = async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/178/media")) return Response.json({ data: [reel("1")] });
    const code = url.searchParams.get("metric") === "likes" ? 4 : 10;
    return Response.json({ error: { message: "No", code } }, { status: 400 });
  };
  const { problem } = await liveInstagram({ ...config, fetch: send }).recentReels(account, 20);
  expect(problem).toMatchObject({ reason: "limit" });
});

test.each([
  [2, true],
  [3, false],
])("of %i reels, reading 2 says whether that was all: %s", async (count, listedAll) => {
  const { instagram } = answering({
    "/v26.0/178/media": { data: Array.from({ length: count }, (_, i) => reel(String(i))) },
  });
  expect(await instagram.recentReels(account, 2)).toMatchObject({ listedAll });
});

test("a list that says it goes on, but not where, isn't taken for all of them", async () => {
  const { instagram } = answering({
    "/v26.0/178/media": { data: [reel("1")], paging: { next: "https://graph.facebook.com/next" } },
  });
  expect(await instagram.recentReels(account, 20)).toMatchObject({ listedAll: false });
});
