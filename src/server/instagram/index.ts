import { env } from "@/env";
import { fakeInstagram } from "./fake";
import { liveInstagram } from "./live";
import type { Instagram } from "./types";

export type * from "./types";

export function instagram(): Instagram {
  const { FAKE_SERVICES, APP_URL, INSTAGRAM_APP_ID, INSTAGRAM_APP_SECRET } = env();
  return FAKE_SERVICES
    ? fakeInstagram(APP_URL)
    : liveInstagram({
        appId: INSTAGRAM_APP_ID!,
        appSecret: INSTAGRAM_APP_SECRET!,
        appUrl: APP_URL,
      });
}
