import { env, type WorkerEnv } from "@/env";
import { localStorage } from "./local";
import { s3Storage } from "./s3";
import type { Storage } from "./types";

export const openStorage = (settings: WorkerEnv): Storage =>
  settings.BUCKET ? s3Storage(settings) : localStorage(settings.STORAGE_DIR);

let cached: Storage | undefined;
export const storage = (): Storage => (cached ??= openStorage(env()));
