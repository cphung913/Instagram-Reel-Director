import type { Readable } from "node:stream";

export type ByteRange = { start: number; end: number };

export interface Storage {
  put(key: string, body: Readable, contentType: string): Promise<void>;
  /** Size in bytes, or null when there is no such file. */
  size(key: string): Promise<number | null>;
  /** `range` is inclusive at both ends, like HTTP. */
  read(key: string, range?: ByteRange): Promise<Readable>;
  deletePrefix(prefix: string): Promise<void>;
}
