import { env } from "@/env";
import { fakeInstagram } from "./fake";
import { liveInstagram } from "./live";
import type { Instagram } from "./types";

export type * from "./types";

export function instagram(): Instagram {
  const { FAKE_SERVICES, APP_URL, META_APP_ID, META_APP_SECRET, META_LOGIN_CONFIG_ID } = env();
  return FAKE_SERVICES
    ? fakeInstagram(APP_URL)
    : liveInstagram({
        appId: META_APP_ID!,
        appSecret: META_APP_SECRET!,
        loginConfigId: META_LOGIN_CONFIG_ID!,
        appUrl: APP_URL,
      });
}
