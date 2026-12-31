import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { users } from "@/db/schema";
import { signInAccount } from "@/server/accounts";
import type { ProfileText } from "@/server/writer/types";

export const encryptionKey = "k".repeat(32);

/** A survey with every question answered, each answer recognisable. */
export const answers: ProfileText = {
  topics: "chess",
  background: "Played in my town's league for ten years",
  audience: "beginners",
  audienceQuestions: "Which opening should I learn first?",
  style: "dry",
  opinions: "Blitz teaches bad habits",
  goal: "Join the club",
  filming: "At my kitchen table",
  avoid: "Politics",
};

export async function createUser(db: Db) {
  const id = randomUUID();
  const userId = await signInAccount(
    db,
    { id, username: "tester", accessToken: "token", expiresAt: new Date("2027-02-01") },
    { allowed: [id], encryptionKey },
  );
  return (await db.query.users.findFirst({ where: eq(users.id, userId!) }))!;
}
