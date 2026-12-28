import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { env } from "@/env";
import { logError } from "@/server/log";
import * as schema from "./schema";

export type Db = NodePgDatabase<typeof schema>;

export function connect(url: string) {
  const pool = new Pool({ connectionString: url, max: 5 });
  // An idle connection dropping must not take the whole process down.
  pool.on("error", (error) => logError("Database connection lost", error));
  return { db: drizzle(pool, { schema }) as Db, close: () => pool.end() };
}

// Kept on globalThis so `next dev` reloads don't open a new pool each time.
const store = globalThis as { __reelDb?: Db };
export function db(): Db {
  return (store.__reelDb ??= connect(env().DATABASE_URL).db);
}
