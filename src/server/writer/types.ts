import type { ReelResults } from "@/server/instagram/types";

export type ProfileText = { topics: string; audience: string; style: string };

/** One part of a script, filmed as one clip. */
export type PartText = {
  /** What to say. Empty when nobody speaks. */
  words: string;
  shot: string;
  framing: string;
  targetSeconds: number;
};

export type CreatorContext = {
  profile: ProfileText;
  /** What the creator likes. Theirs to edit, so it outranks anything inferred. */
  tasteSummary: string;
  pastReels: { caption: string | null; postedAt: Date; results: ReelResults }[];
  decidedIdeas: { hook: string; accepted: boolean; reason: string | null }[];
  undecidedHooks: string[];
  scriptEdits: { byCreator: boolean; request: string | null; before: PartText; after: PartText }[];
};

export type Suggestions = {
  tasteSummary: string;
  ideas: { hook: string; fit: string }[];
};

export interface Writer {
  draftProfile(pastReels: CreatorContext["pastReels"]): Promise<ProfileText>;
  suggestIdeas(context: CreatorContext, count: number): Promise<Suggestions>;
  writeScript(
    context: CreatorContext,
    idea: { hook: string; fit: string },
  ): Promise<{ title: string; parts: PartText[] }>;
  rewritePart(
    context: CreatorContext,
    script: { title: string; parts: PartText[] },
    index: number,
    request: string,
  ): Promise<PartText>;
}
