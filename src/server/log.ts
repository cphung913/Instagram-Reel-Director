import { DrizzleQueryError } from "drizzle-orm";

/**
 * Logs an error without the values that were being saved. A database error normally carries
 * them all, which could put a token or someone's private text in the logs.
 */
export function logError(label: string, error: unknown) {
  console.error(label, describe(error));
}

function describe(error: unknown): string {
  if (error instanceof DrizzleQueryError) {
    const code = (error.cause as { code?: string } | undefined)?.code ?? "no code";
    return `Database error (${code}) in: ${error.query}`;
  }
  if (!(error instanceof Error)) return String(error);
  const cause = error.cause === undefined ? "" : `\nCaused by: ${describe(error.cause)}`;
  return `${error.stack}${cause}`;
}
