import { ApiError, FinishReason, GoogleGenAI, ThinkingLevel, type Part } from "@google/genai";
import { z } from "zod";
import { UserError } from "./errors";
import { logError } from "./log";

/** A key and the model to use it with. Free limits are counted for each model separately. */
export type Gemini = {
  client: GoogleGenAI;
  model: string;
  /** The setting that changes the model, for messages. */
  setting: "GEMINI_MODEL" | "GEMINI_CRITIQUE_MODEL";
};

type Question<Schema extends z.ZodType> = {
  system: string;
  parts: Part[];
  /** The shape of the answer. Descriptions in it reach the model. */
  schema: Schema;
  /** Said when Gemini won't answer. */
  ifDeclined?: string;
};

const DECLINED = new Set<FinishReason | undefined>([
  FinishReason.SAFETY,
  FinishReason.RECITATION,
  FinishReason.BLOCKLIST,
  FinishReason.PROHIBITED_CONTENT,
  FinishReason.SPII,
]);

/** The longest a question may take, with a retry and the wait before it. */
const TOTAL_MS = 270_000;

export const geminiClient = (apiKey: string) =>
  new GoogleGenAI({
    apiKey,
    // Otherwise a variable in the shell could send calls to Google Cloud, which has other terms.
    vertexai: false,
    httpOptions: {
      // For each try, and longer than the whole question may take. A try that ran out would be sent
      // again, and the first can still count against the limit.
      timeout: TOTAL_MS + 30_000,
      // Not 429. Another try can't help there, and could count against the limit.
      retryOptions: { attempts: 2, httpStatusCodes: [500, 502, 503, 504] },
    },
  });

/** `<` is written as an escape, so nothing inside can close the block early. */
export const data = (value: unknown) =>
  `<data>\n${JSON.stringify(value, null, 1).replaceAll("<", "\\u003c")}\n</data>`;

export async function askGemini<Schema extends z.ZodType>(
  { client, model, setting }: Gemini,
  {
    system,
    parts,
    schema,
    ifDeclined = "Gemini declined to answer this. Try wording it differently.",
  }: Question<Schema>,
  totalMs = TOTAL_MS,
): Promise<z.output<Schema>> {
  let response;
  try {
    response = await client.models.generateContent({
      model,
      contents: [{ role: "user", parts }],
      config: {
        systemInstruction: system,
        responseMimeType: "application/json",
        responseJsonSchema: z.toJSONSchema(schema, {
          // What we fall back to is no business of the model's, and Google doesn't list the word.
          override: ({ jsonSchema }) => void delete jsonSchema.default,
        }),
        thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
        abortSignal: AbortSignal.timeout(totalMs),
      },
    });
  } catch (error) {
    if (error instanceof ApiError) throw new UserError(refusal(error, { model, setting }));
    logError("No answer from Gemini", error);
    throw new UserError(NO_ANSWER);
  }
  const finish = response.candidates?.[0]?.finishReason;
  if (response.promptFeedback?.blockReason || DECLINED.has(finish)) throw new UserError(ifDeclined);
  // Read only now, because an answer that stopped early is often half a JSON object.
  try {
    if (finish !== FinishReason.STOP) throw new Error(`Stopped: ${finish}`);
    return schema.parse(parseJson(response.text ?? ""));
  } catch (error) {
    logError("Unusable answer from Gemini", error);
    throw new UserError("Gemini's answer couldn't be used. Please try again.");
  }
}

const NO_ANSWER = "Gemini didn't answer. Please try again in a minute.";

const failureSchema = z.object({
  error: z.object({
    message: z.string(),
    status: z.string().optional(),
    details: z
      .array(
        z.object({
          reason: z.string().optional(),
          violations: z.array(z.object({ quotaId: z.string().optional() })).optional(),
        }),
      )
      .default([]),
  }),
});

/** Says what to fix. The log gets only codes, because Google's message can repeat the key. */
function refusal({ status, message }: ApiError, used: Pick<Gemini, "model" | "setting">): string {
  const answer = failureSchema.safeParse(tryJson(message));
  const failure = answer.success ? answer.data.error : undefined;
  const reasons = failure?.details.flatMap(({ reason }) => reason ?? []) ?? [];
  logError("Gemini refused a request", [status, failure?.status, ...reasons].join(" "));

  if (status >= 500) return NO_ANSWER;
  if (status === 429) return limitReached(failure, used);
  if (status === 401 || status === 403 || reasons.includes("API_KEY_INVALID"))
    return "Gemini didn't accept the API key. Correct GEMINI_API_KEY and restart the app and the worker.";
  return `Gemini turned the request down (${status}): ${failure?.message ?? "No reason was given."}`;
}

function limitReached(
  failure: z.output<typeof failureSchema>["error"] | undefined,
  { model, setting }: Pick<Gemini, "model" | "setting">,
): string {
  const quotas = failure?.details.flatMap(({ violations }) => violations ?? []) ?? [];
  const other = `set ${setting} to another model and restart the app and the worker`;
  if (/limit: 0\b/.test(failure?.message ?? ""))
    return `This Gemini key can't use ${model} for free. To go on, ${other}.`;
  if (quotas.some(({ quotaId }) => quotaId?.includes("PerDay")))
    return `Today's Gemini limit for ${model} is used up. It starts again at midnight Pacific time. To go on now, ${other}.`;
  if (quotas.some(({ quotaId }) => quotaId?.includes("PerMinute")))
    return "That was more than Gemini allows in a minute. Wait a minute and try again.";
  return "A Gemini limit is reached. Try again later, or check your limits in Google AI Studio.";
}

function tryJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** JSON.parse quotes the text it can't read in its error, which would put it in the logs. */
function parseJson(text: string): unknown {
  const value = tryJson(text);
  if (value === undefined) throw new Error("Not JSON");
  return value;
}
