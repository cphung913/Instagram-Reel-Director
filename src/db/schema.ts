import {
  type AnyPgColumn,
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  real,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import type { Problem } from "@/media/checks";
import type { Critique } from "@/server/critic/types";
import type { ReelResults } from "@/server/instagram/types";
import type { PartText } from "@/server/writer/types";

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
  /** Null when it lasts until the user removes the app from Instagram. */
  accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
  /** Set while Gemini works for this user, see server/one-at-a-time.ts. */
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
  background: text("background").notNull().default(""),
  audience: text("audience").notNull().default(""),
  audienceQuestions: text("audience_questions").notNull().default(""),
  style: text("style").notNull().default(""),
  opinions: text("opinions").notNull().default(""),
  goal: text("goal").notNull().default(""),
  filming: text("filming").notNull().default(""),
  avoid: text("avoid").notNull().default(""),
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
    about: text("about").notNull().default(""),
    fit: text("fit").notNull().default(""),
    source: ideaSource("source").notNull(),
    status: ideaStatus("status").notNull().default("pending"),
    decisionReason: text("decision_reason"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.userId, t.status)],
);

export const reels = pgTable(
  "reels",
  {
    id: id(),
    userId: userId(),
    ideaId: uuid("idea_id").references(() => ideas.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.userId)],
);

export const parts = pgTable(
  "parts",
  {
    id: id(),
    reelId: uuid("reel_id")
      .notNull()
      .references(() => reels.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    words: text("words").notNull(),
    shot: text("shot").notNull(),
    framing: text("framing").notNull(),
    targetSeconds: integer("target_seconds").notNull(),
    chosenClipId: uuid("chosen_clip_id").references((): AnyPgColumn => clips.id, {
      onDelete: "set null",
    }),
    /** Once the user picks a take, newer takes no longer replace it. */
    chosenByUser: boolean("chosen_by_user").notNull().default(false),
    /** Goes up with every change to the text, to notice that a page is out of date. */
    version: integer("version").notNull().default(1),
  },
  (t) => [index().on(t.reelId)],
);

/** Every script change is kept, because later scripts learn from them. */
export const scriptEdits = pgTable(
  "script_edits",
  {
    id: id(),
    userId: userId(),
    source: text("source", { enum: ["user", "rewrite"] }).notNull(),
    /** What the user asked for, when the app did the rewriting. */
    request: text("request"),
    before: jsonb("before").$type<PartText>().notNull(),
    after: jsonb("after").$type<PartText>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.userId)],
);

export const clipStatus = pgEnum("clip_status", ["processing", "ready", "failed"]);

export const clips = pgTable(
  "clips",
  {
    id: id(),
    partId: uuid("part_id")
      .notNull()
      .references((): AnyPgColumn => parts.id, { onDelete: "cascade" }),
    /** Where the files are: the original as uploaded, and the converted copy once ready. */
    folder: text("folder").notNull(),
    /** The original is kept in the pieces it was uploaded in. */
    pieces: integer("pieces").notNull(),
    status: clipStatus("status").notNull().default("processing"),
    /** Shown to the user when the status is failed. */
    error: text("error"),
    problems: jsonb("problems").$type<Problem[]>().notNull().default([]),
    tips: jsonb("tips").$type<string[]>().notNull().default([]),
    seconds: real("seconds"),
    /** What the AI is doing with this take. Null for takes from before it could watch any. */
    critiqueStatus: clipStatus("critique_status"),
    critique: jsonb("critique").$type<Critique>(),
    /** Shown to the user when the critique's status is failed. */
    critiqueError: text("critique_error"),
    /** The script when this take was uploaded, to notice later changes. */
    words: text("words").notNull(),
    shot: text("shot").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.partId)],
);

export const exportStatus = pgEnum("export_status", ["processing", "ready", "failed"]);

/** Finished reels. Named `reelExports` because `exports` means something else in some tools. */
export const reelExports = pgTable(
  "reel_exports",
  {
    id: id(),
    reelId: uuid("reel_id")
      .notNull()
      .references(() => reels.id, { onDelete: "cascade" }),
    /** The takes it is made of, in order. */
    clipIds: jsonb("clip_ids").$type<string[]>().notNull(),
    folder: text("folder").notNull(),
    /** Whether what is said shows on the picture. */
    captions: boolean("captions").notNull().default(false),
    status: exportStatus("status").notNull().default("processing"),
    /** Shown to the user when the status is failed. */
    error: text("error"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index().on(t.reelId)],
);

export type User = typeof users.$inferSelect;
export type Profile = typeof profiles.$inferSelect;
export type PastReelRow = typeof pastReels.$inferSelect;
export type Idea = typeof ideas.$inferSelect;
export type Reel = typeof reels.$inferSelect;
export type Part = typeof parts.$inferSelect;
export type Clip = typeof clips.$inferSelect;
export type ReelExport = typeof reelExports.$inferSelect;
