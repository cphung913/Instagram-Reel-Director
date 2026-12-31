import { fakeWriter } from "./fake-writer.ts";

// Loaded into the website's process by playwright.config.ts, before the app starts. The app runs its
// real code and only the network is replaced, so nothing in the app can switch this on.

type Script = { title: string; parts: Parameters<typeof fakeWriter.rewritePart>[1]["parts"] };

/** Reads what the app asked for from the prompt and the wanted shape of the answer. */
async function answer(body: string): Promise<unknown> {
  const { messages, output_config } = JSON.parse(body);
  const prompt: string = messages[0].content;
  const data = JSON.parse(prompt.match(/<data>\n([\s\S]*)\n<\/data>/)![1]!);
  const wanted = output_config.format.schema.properties;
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

async function claude(request: Request): Promise<Response> {
  const content = await answer(await request.text());
  if (content === null)
    return Response.json(
      { type: "error", error: { type: "overloaded_error", message: "Overloaded" } },
      { status: 529, headers: { "x-should-retry": "false" } },
    );
  return Response.json({
    id: "msg_test",
    type: "message",
    role: "assistant",
    model: "claude-opus-5-6",
    stop_reason: "end_turn",
    usage: { input_tokens: 1, output_tokens: 1 },
    content: [{ type: "text", text: JSON.stringify(content) }],
  });
}

const real = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const request = new Request(input, init);
  const { hostname, pathname } = new URL(request.url);
  if (hostname === "localhost" || hostname === "127.0.0.1") return real(request);
  if (hostname === "api.anthropic.com" && pathname === "/v1/messages") return claude(request);
  throw new Error(`Tests use no network, but something asked for ${hostname}${pathname}`);
};
