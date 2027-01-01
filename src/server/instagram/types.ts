import type { InstagramError } from "./errors";

export type ReelResults = {
  views?: number;
  reach?: number;
  likes?: number;
  comments?: number;
  shares?: number;
  saved?: number;
  ig_reels_avg_watch_time?: number;
  reels_skip_rate?: number;
};

export type InstagramAccount = {
  id: string;
  username: string;
  accessToken: string;
  /** Null when it lasts until the user removes the app. */
  expiresAt: Date | null;
};

export type PastReel = {
  id: string;
  postedAt: Date;
  permalink?: string;
  caption?: string;
  results: ReelResults;
};

export interface Instagram {
  authorizeUrl(state: string, options: { popup: boolean }): string;
  /** Swaps the one-time code for every account the user shared, which can be none or several. */
  signIn(code: string): Promise<InstagramAccount[]>;
  recentReels(
    account: Pick<InstagramAccount, "id" | "accessToken">,
    limit: number,
  ): Promise<{
    /** Newest first. */
    reels: PastReel[];
    /** False when there are older reels than these. */
    listedAll: boolean;
    /** What didn't come through for at least one reel, in words for the user. */
    refused: string[];
    /** Why, when Instagram said so. */
    problem: InstagramError | null;
  }>;
}
