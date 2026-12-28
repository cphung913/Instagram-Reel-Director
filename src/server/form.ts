import "server-only";
import { unstable_rethrow } from "next/navigation";
import type { User } from "@/db/schema";
import { userMessage } from "./errors";
import { requireUser } from "./session";

export type FormState = { error?: string; done?: string };

/** Runs a form action for the signed-in user and turns failures into a message. */
export async function withUser(run: (user: User) => Promise<string | void>): Promise<FormState> {
  const user = await requireUser();
  try {
    return { done: (await run(user)) ?? undefined };
  } catch (error) {
    unstable_rethrow(error);
    return { error: userMessage(error) };
  }
}
