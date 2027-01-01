import { z } from "zod";

/** What went wrong, as far as it changes what someone can do about it. */
export type Reason =
  /** Meta doesn't accept the app's ID or secret. */
  | "secret"
  /** The address people come back to isn't the one saved in the Meta app. */
  | "redirect"
  /** The one-time code from a sign-in is old or already used. */
  | "expired"
  /** The saved access has ended. */
  | "access"
  | "permission"
  | "limit"
  /** No answer, or a fault on Meta's side. */
  | "busy"
  | "unknown";

/** Its message never holds anything from Meta. What Meta said is in the cause, for the log. */
export class InstagramError extends Error {
  constructor(
    message: string,
    readonly reason: Reason = "unknown",
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

const refusal = z.object({
  error: z.object({
    message: z.string().default(""),
    code: z.number().optional(),
    error_subcode: z.number().optional(),
  }),
});

/**
 * Meta can repeat a token or code it was given. What was sent is taken out, and so is any other long
 * run of letters and digits, along with line breaks that could fake a line in the log.
 */
export function forLog(text: string, sent: Iterable<string> = []): string {
  let safe = text;
  for (const value of sent) if (value) safe = safe.replaceAll(value, "[hidden]");
  return safe
    .replace(/[\w|%-]{25,}/g, "[hidden]")
    .replace(/[\s\p{C}]+/gu, " ")
    .slice(0, 300);
}

/**
 * The codes are from https://developers.facebook.com/docs/graph-api/guides/error-handling. That page
 * leaves out the ones for a failed sign-in, which also share codes, so Meta's words decide there.
 */
function reasonFor(status: number, code = 0, subcode = 0, message = ""): Reason {
  if (/client secret|validating application/i.test(message) || code === 101) return "secret";
  if (/redirect_uri/i.test(message) || code === 191 || subcode === 36008) return "redirect";
  if (/code has (expired|been used)/i.test(message)) return "expired";
  if (status === 429 || [4, 17, 32, 341, 613, 80002].includes(code)) return "limit";
  if (code === 190 || code === 102) return "access";
  if (code === 3 || code === 10 || (code >= 200 && code <= 299)) return "permission";
  if (status >= 500 || code === 2) return "busy";
  return "unknown";
}

/** `where` is the path alone, and `sent` the values that must not reach the log. */
export function refused(
  status: number,
  body: unknown,
  where: string,
  sent: Iterable<string>,
): InstagramError {
  const { data } = refusal.safeParse(body);
  const { message, code, error_subcode: subcode } = data?.error ?? {};
  const cause =
    data &&
    new Error(
      `Meta: ${forLog(message!, sent)} (code ${code ?? "none"}, subcode ${subcode ?? "none"})`,
    );
  return new InstagramError(
    `Instagram said ${status} (${where})`,
    reasonFor(status, code, subcode, message),
    { cause },
  );
}

/** How Meta's own page ended a sign-in without a code. Null when it didn't. */
export function endedAtMeta(
  query: URLSearchParams,
): { problem: "cancelled" } | { problem: "refused"; log: string } | null {
  const error = query.get("error");
  const code = query.get("error_code");
  if (!error && !code) return null;
  if (error === "access_denied" && (query.get("error_reason") ?? "user_denied") === "user_denied")
    return { problem: "cancelled" };
  const said = query.get("error_description") ?? query.get("error_message") ?? "";
  return { problem: "refused", log: forLog(`${error ?? ""} ${code ?? ""} ${said}`.trim()) };
}
