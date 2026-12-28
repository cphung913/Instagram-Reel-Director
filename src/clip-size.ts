const MB = 1024 * 1024;

export const MAX_CLIP_MB = 500;
export const MAX_CLIP_BYTES = MAX_CLIP_MB * MB;

/**
 * A clip is uploaded in pieces of this size. Railway cuts off any request that takes over five
 * minutes, and after a dropped connection only the last piece has to be sent again.
 */
export const PIECE_BYTES = 4 * MB;

/** How large each piece of a file is. */
export const pieceSizes = (bytes: number) =>
  Array.from({ length: Math.ceil(bytes / PIECE_BYTES) }, (_, i) =>
    Math.min(PIECE_BYTES, bytes - i * PIECE_BYTES),
  );
