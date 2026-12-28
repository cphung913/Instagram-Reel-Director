/** Everything of a user's sits in their folder, so deleting it is one call. */
export const folders = {
  user: (userId: string) => `users/${userId}`,
  reel: (userId: string, reelId: string) => `users/${userId}/${reelId}`,
  export: (userId: string, reelId: string, exportId: string) =>
    `users/${userId}/${reelId}/finished/${exportId}`,
  part: (userId: string, reelId: string, partId: string) => `users/${userId}/${reelId}/${partId}`,
};
