import { env } from "@/env";
import { liveInstagram } from "./live";
import type { Instagram } from "./types";

export type * from "./types";

export function instagram(): Instagram {
  const { APP_URL, META_APP_ID, META_APP_SECRET, META_LOGIN_CONFIG_ID } = env();
  return liveInstagram({
    appId: META_APP_ID!,
    appSecret: META_APP_SECRET!,
    loginConfigId: META_LOGIN_CONFIG_ID!,
    appUrl: APP_URL,
  });
}
