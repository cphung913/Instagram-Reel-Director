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
  expiresAt: Date;
};

export type PastReel = {
  id: string;
  postedAt: Date;
  permalink?: string;
  caption?: string;
  results: ReelResults;
};

export interface Instagram {
  authorizeUrl(state: string): string;
  /** Swaps the one-time code from Instagram for the account and a long-lived token. */
  signIn(code: string): Promise<InstagramAccount>;
  recentReels(accessToken: string, limit: number): Promise<PastReel[]>;
}
