import { critique } from "./fake-critic.ts";
import { PAST_REELS } from "./fake-instagram.ts";
import { fakeWriter } from "./fake-writer.ts";

// Loaded into the website and the worker by playwright.config.ts, before they start. They run
// their real code and only the network is replaced, so nothing in the app can switch this on.

type Script = { title: string; parts: Parameters<typeof fakeWriter.rewritePart>[1]["parts"] };

/** Reads what the app asked for from the prompt and the wanted shape of the answer. */
async function answer(body: string): Promise<unknown> {
  const { contents, generationConfig } = JSON.parse(body);
  const parts: { text?: string; inlineData?: { mimeType: string } }[] = contents[0].parts;
  const prompt = parts.find((part) => part.text)!.text!;
  const data = JSON.parse(prompt.match(/<data>\n([\s\S]*)\n<\/data>/)![1]!);
  const wanted = generationConfig.responseJsonSchema.properties;
  // Leaves tests time to do something else meanwhile.
  const typed: string = data.request ?? data.idea?.about ?? data.profile?.topics ?? "";
  if (typed.startsWith("slow")) await new Promise((resolve) => setTimeout(resolve, 4000));
  if (typed.endsWith("fail")) return null;
  if (wanted.heard) {
    if (parts[0]?.inlineData?.mimeType !== "video/mp4") throw new Error("No video was sent");
    // One part of the sample script has no words, and the critique of that one fails.
    if (!data.words) return null;
    const { notes, ...rest } = critique;
    const asked = Object.keys(wanted.notes.properties);
    const found = Object.fromEntries(
      notes.map(({ area, at, ...note }) => [
        area,
        { ...note, at: at === null ? null : `00:0${at}` },
      ]),
    );
    const plain = { seen: "Nothing stands out.", verdict: "good", at: null, fix: "" };
    return {
      ...rest,
      notes: Object.fromEntries(asked.map((area) => [area, found[area] ?? plain])),
    };
  }
  if (wanted.topics) return fakeWriter.draftProfile(data);
  if (wanted.ideas)
    return fakeWriter.suggestIdeas(data, Number(prompt.match(/Suggest exactly (\d+)/)![1]));
  if (wanted.parts) return fakeWriter.writeScript(data.creator, data.idea);
  const { creator, script, request } = data as {
    creator: Parameters<typeof fakeWriter.rewritePart>[0];
    script: Script;
    request: string;
  };
  const index = Number(prompt.match(/Rewrite part (\d+)/)![1]) - 1;
  return fakeWriter.rewritePart(creator, script, index, request);
}

async function gemini(request: Request): Promise<Response> {
  const content = await answer(await request.text());
  if (content === null)
    return Response.json(
      { error: { code: 503, message: "High demand", status: "UNAVAILABLE" } },
      { status: 503 },
    );
  return Response.json({
    candidates: [
      {
        finishReason: "STOP",
        content: { role: "model", parts: [{ text: JSON.stringify(content) }] },
      },
    ],
  });
}

/** Sign-in codes that Meta turns down, and what it says then. */
const REFUSED_CODES: Record<string, object> = {
  "wrong-secret": { message: "Error validating client secret.", code: 1 },
  "wrong-address": {
    message: "Error validating verification code.",
    code: 100,
    error_subcode: 36008,
  },
  "too-often": { message: "Application request limit reached", code: 4 },
  strange: { message: "Something new", code: 99999 },
};

/** Each sign-in code is its own account, so tests can sign in as different people. */
function instagram({ pathname, searchParams }: URL): Response {
  const path = pathname.replace(/^\/v[\d.]+\//, "");
  const code = searchParams.get("code");
  if (code && Object.hasOwn(REFUSED_CODES, code))
    return Response.json({ error: REFUSED_CODES[code] }, { status: 400 });
  if (path === "oauth/access_token")
    return Response.json({ access_token: searchParams.get("code") });
  if (path === "me/assigned_instagram_accounts")
    return Response.json({
      data: [{ id: searchParams.get("access_token"), username: "demo.creator" }],
    });
  if (path === `${searchParams.get("access_token")}/media`)
    return Response.json({
      data: PAST_REELS.map(({ id, postedAt }) => ({
        id,
        media_type: "VIDEO",
        timestamp: postedAt.toISOString(),
      })),
    });
  const [id, insights] = path.split("/");
  const reel = PAST_REELS.find((known) => known.id === id);
  if (!reel) return Response.json({ error: { message: "Unknown address" } }, { status: 400 });
  if (!insights) return Response.json({ id, caption: reel.caption });
  const value = (reel.results as Record<string, number>)[searchParams.get("metric")!];
  return value === undefined
    ? Response.json({ error: { message: "Not available" } }, { status: 400 })
    : Response.json({ data: [{ values: [{ value }] }] });
}

const real = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const request = new Request(input, init);
  const url = new URL(request.url);
  const { hostname, pathname } = url;
  if (hostname === "localhost" || hostname === "127.0.0.1") return real(request);
  if (
    hostname === "generativelanguage.googleapis.com" &&
    /^\/v1\/models\/[^/]+:generateContent$/.test(pathname)
  )
    return gemini(request);
  if (hostname === "graph.facebook.com") return instagram(url);
  throw new Error(`Tests use no network, but something asked for ${hostname}${pathname}`);
};
