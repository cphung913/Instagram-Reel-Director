import {
  boolean,
  index,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import type { ReelResults } from "@/server/instagram/types";

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

export const users = pgTable("users", {
  id: id(),
  instagramId: text("instagram_id").notNull().unique(),
  username: text("username").notNull(),
  /** AES-256-GCM, see server/crypto.ts. Never sent to the browser. */
  accessTokenEncrypted: text("access_token_encrypted").notNull(),
  accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }).notNull(),
  /** Set while Claude works for this user, see server/one-at-a-time.ts. */
  busySince: timestamp("busy_since", { withTimezone: true }),
  createdAt: createdAt(),
});

const userId = () =>
  uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" });

export const profiles = pgTable("profiles", {
  userId: userId().primaryKey(),
  topics: text("topics").notNull().default(""),
  audience: text("audience").notNull().default(""),
  style: text("style").notNull().default(""),
  tasteSummary: text("taste_summary").notNull().default(""),
  /** Once the user edits the summary, the app never overwrites it. */
  tasteEdited: boolean("taste_edited").notNull().default(false),
  confirmed: boolean("confirmed").notNull().default(false),
  updatedAt: updatedAt(),
});

export const pastReels = pgTable(
  "past_reels",
  {
    id: id(),
    userId: userId(),
    instagramMediaId: text("instagram_media_id").notNull(),
    postedAt: timestamp("posted_at", { withTimezone: true }).notNull(),
    permalink: text("permalink"),
    caption: text("caption"),
    results: jsonb("results").$type<ReelResults>().notNull(),
  },
  (t) => [unique().on(t.userId, t.instagramMediaId)],
);

export const ideaSource = pgEnum("idea_source", ["suggested", "typed"]);
export const ideaStatus = pgEnum("idea_status", ["pending", "accepted", "rejected"]);

export const ideas = pgTable(
  "ideas",
  {
    id: id(),
    userId: userId(),
    hook: text("hook").notNull(),
    fit: text("fit").notNull().default(""),
    source: ideaSource("source").notNull(),
    status: ideaStatus("status").notNull().default("pending"),
    decisionReason: text("decision_reason"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.userId, t.status)],
);

export type User = typeof users.$inferSelect;
export type Profile = typeof profiles.$inferSelect;
export type PastReelRow = typeof pastReels.$inferSelect;
export type Idea = typeof ideas.$inferSelect;
