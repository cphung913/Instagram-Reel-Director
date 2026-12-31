import { critique } from "./fake-critic.ts";
import { fakeWriter } from "./fake-writer.ts";

// Loaded into the website and the worker by playwright.config.ts, before the app starts. The app runs its
// real code and only the network is replaced, so nothing in the app can switch this on.

type Script = { title: string; parts: Parameters<typeof fakeWriter.rewritePart>[1]["parts"] };

/** Reads what the app asked for from the prompt and the wanted shape of the answer. */
async function answer(body: string): Promise<unknown> {
  const { contents, generationConfig } = JSON.parse(body);
  const parts: { text?: string; inlineData?: { mimeType: string } }[] = contents[0].parts;
  const prompt = parts.find((part) => part.text)!.text!;
  const data = JSON.parse(prompt.match(/<data>\n([\s\S]*)\n<\/data>/)![1]!);
  const wanted = generationConfig.responseJsonSchema.properties;
  if (wanted.heard) {
    if (parts[0]?.inlineData?.mimeType !== "video/mp4") throw new Error("No video was sent");
    // One part of the sample script has no words, and the critique of that one fails.
    if (!data.words) return null;
    const { notes, ...rest } = critique;
    const asked = Object.keys(wanted.notes.properties);
    const found = Object.fromEntries(notes.map(({ area, ...note }) => [area, note]));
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
  // Leaves tests time to do something else meanwhile.
  if (request.startsWith("slow")) await new Promise((resolve) => setTimeout(resolve, 3000));
  if (request.endsWith("fail")) return null;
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

const real = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const request = new Request(input, init);
  const { hostname, pathname } = new URL(request.url);
  if (hostname === "localhost" || hostname === "127.0.0.1") return real(request);
  if (
    hostname === "generativelanguage.googleapis.com" &&
    /^\/v1\/models\/[^/]+:generateContent$/.test(pathname)
  )
    return gemini(request);
  throw new Error(`Tests use no network, but something asked for ${hostname}${pathname}`);
};
