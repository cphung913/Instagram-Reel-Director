import { logError } from "./log";

/** An error whose message is written for the person using the app. */
export class UserError extends Error {}

/** Someone's page was behind. The message tells them, so saving again is their choice. */
export class OutdatedError extends UserError {}

export function userMessage(error: unknown): string {
  if (error instanceof UserError) return error.message;
  logError("Unexpected error", error);
  return "Something went wrong on our side. Please try again.";
}
