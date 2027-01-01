import type { ReelResults } from "@/server/instagram/types";

/** The survey, in the creator's own words. Ideas rest on it, most of all before any reel is posted. */
export type ProfileText = {
  topics: string;
  /** What they have done themselves, which is all an idea may claim about them. */
  background: string;
  audience: string;
  /** What that audience asks, and what the creator tells them. */
  audienceQuestions: string;
  style: string;
  opinions: string;
  goal: string;
  filming: string;
  avoid: string;
};

/** The answers that past reels can suggest. */
export type ProfileDraft = Pick<ProfileText, "topics" | "audience" | "style">;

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
  decidedIdeas: (IdeaStory & { accepted: boolean; reason: string | null })[];
  undecidedIdeas: IdeaStory[];
  scriptEdits: { byCreator: boolean; request: string | null; before: PartText; after: PartText }[];
};

/**
 * `hook` is the first line said to camera. Empty for an idea the creator typed, where `about` holds
 * their words, because they were asked what the reel is about.
 */
export type IdeaStory = { hook: string; about: string };

export type IdeaText = IdeaStory & { fit: string };

export type Suggestions = {
  tasteSummary: string;
  ideas: IdeaText[];
};

export interface Writer {
  draftProfile(pastReels: CreatorContext["pastReels"]): Promise<ProfileDraft>;
  suggestIdeas(context: CreatorContext, count: number): Promise<Suggestions>;
  writeScript(
    context: CreatorContext,
    idea: IdeaText,
  ): Promise<{ title: string; parts: PartText[] }>;
  rewritePart(
    context: CreatorContext,
    script: { title: string; parts: PartText[] },
    index: number,
    request: string,
  ): Promise<PartText>;
}
