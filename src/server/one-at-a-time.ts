import { and, eq, isNull, lt, or } from "drizzle-orm";
import type { Db } from "@/db/client";
import { users } from "@/db/schema";
import { UserError } from "./errors";

/** Longer than Instagram and Gemini can take together, so a claim left by a crash runs out. */
const EXPIRES_MS = 10 * 60 * 1000;

/**
 * Runs slow work that costs money or uses up a limit for a user only if none is running already. Without this, a second tab
 * or a reload spends twice and gets two of everything.
 */
export async function oneAtATime<T>(db: Db, userId: string, work: () => Promise<T>): Promise<T> {
  const busySince = new Date();
  const claimed = await db
    .update(users)
    .set({ busySince })
    .where(
      and(
        eq(users.id, userId),
        or(
          isNull(users.busySince),
          lt(users.busySince, new Date(busySince.getTime() - EXPIRES_MS)),
        ),
      ),
    )
    .returning({ id: users.id });
  if (!claimed.length)
    throw new UserError("Still working on your last request. Give it a minute, then reload.");
  try {
    return await work();
  } finally {
    await db
      .update(users)
      .set({ busySince: null })
      .where(and(eq(users.id, userId), eq(users.busySince, busySince)));
  }
}
