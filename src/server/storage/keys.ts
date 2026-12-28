/** Everything of a user's sits in their folder, so deleting it is one call. */
export const folders = {
  user: (userId: string) => `users/${userId}`,
  reel: (userId: string, reelId: string) => `users/${userId}/${reelId}`,
  part: (userId: string, reelId: string, partId: string) => `users/${userId}/${reelId}/${partId}`,
};
