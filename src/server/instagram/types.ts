export type InstagramAccount = {
  id: string;
  username: string;
  accessToken: string;
  expiresAt: Date;
};

export interface Instagram {
  authorizeUrl(state: string): string;
  /** Swaps the one-time code from Instagram for the account and a long-lived token. */
  signIn(code: string): Promise<InstagramAccount>;
}
