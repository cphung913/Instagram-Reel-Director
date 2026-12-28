import { pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const users = pgTable("users", {
  id: id(),
  instagramId: text("instagram_id").notNull().unique(),
  username: text("username").notNull(),
  /** AES-256-GCM, see server/crypto.ts. Never sent to the browser. */
  accessTokenEncrypted: text("access_token_encrypted").notNull(),
  accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
});

export type User = typeof users.$inferSelect;
