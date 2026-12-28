import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { users } from "@/db/schema";
import { signInAccount } from "@/server/accounts";

export const encryptionKey = "k".repeat(32);

export async function createUser(db: Db) {
  const id = randomUUID();
  const userId = await signInAccount(
    db,
    { id, username: "tester", accessToken: "token", expiresAt: new Date("2027-02-01") },
    { allowed: [id], encryptionKey },
  );
  return (await db.query.users.findFirst({ where: eq(users.id, userId!) }))!;
}
