import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { env } from "@/env";
import { logError } from "@/server/log";

export const dynamic = "force-dynamic";

/**
 * Railway sends people to a new version only once this answers 200, so a
 * missing setting or unreachable database never replaces a working version.
 */
export async function GET() {
  try {
    await db().execute(sql`select 1`);
  } catch (error) {
    logError("Health check failed", error);
    return Response.json({ status: "unavailable" }, { status: 503 });
  }
  return Response.json({ status: "ok", version: env().RAILWAY_GIT_COMMIT_SHA ?? "dev" });
}
