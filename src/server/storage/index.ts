import { env } from "@/env";
import { localStorage } from "./local";
import { s3Storage } from "./s3";
import type { Storage } from "./types";

export type { ByteRange, Storage } from "./types";

let cached: Storage | undefined;
export function storage(): Storage {
  return (cached ??= env().BUCKET ? s3Storage(env()) : localStorage(env().STORAGE_DIR));
}
