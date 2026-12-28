import { z } from "zod";
import type { Instagram } from "./types";

const GRAPH = "https://graph.instagram.com";
const VERSION = "v26.0";
const SCOPES = ["instagram_business_basic", "instagram_business_manage_insights"];

const shortToken = z.object({ access_token: z.string() });
/** Meta's docs show some answers wrapped in a list. Both forms are accepted. */
const maybeWrapped = <T extends z.ZodType>(answer: T) =>
  z.union([z.object({ data: z.array(answer).min(1) }).transform((v) => v.data[0]!), answer]);
const longToken = z.object({ access_token: z.string(), expires_in: z.number() });
// Text only: as a number, an ID this long would be rounded to someone else's.
const account = z.object({ user_id: z.string(), username: z.string() });

export class InstagramError extends Error {}

type Config = { appId: string; appSecret: string; appUrl: string; fetch?: typeof fetch };

export function liveInstagram(config: Config): Instagram {
  const send = config.fetch ?? fetch;
  const redirectUri = `${config.appUrl}/api/auth/instagram/callback`;

  async function call<T>(schema: z.ZodType<T>, url: string, init?: RequestInit): Promise<T> {
    // Messages name only the path: the query string can carry tokens.
    const where = new URL(url).pathname;
    let response: Response;
    try {
      response = await send(url, { ...init, signal: AbortSignal.timeout(30_000) });
    } catch {
      throw new InstagramError(`Instagram did not answer (${where})`);
    }
    if (!response.ok) throw new InstagramError(`Instagram said ${response.status} (${where})`);
    const parsed = schema.safeParse(await response.json().catch(() => null));
    if (!parsed.success) throw new InstagramError(`Unexpected answer from Instagram (${where})`);
    return parsed.data;
  }

  const get = <T>(schema: z.ZodType<T>, path: string, params: Record<string, string>) =>
    call(schema, `${GRAPH}/${path}?${new URLSearchParams(params)}`);

  return {
    authorizeUrl(state) {
      const params = new URLSearchParams({
        client_id: config.appId,
        redirect_uri: redirectUri,
        response_type: "code",
        scope: SCOPES.join(","),
        state,
      });
      return `https://www.instagram.com/oauth/authorize?${params}`;
    },

    async signIn(code) {
      const short = await call(
        maybeWrapped(shortToken),
        "https://api.instagram.com/oauth/access_token",
        {
          method: "POST",
          body: new URLSearchParams({
            client_id: config.appId,
            client_secret: config.appSecret,
            grant_type: "authorization_code",
            redirect_uri: redirectUri,
            code,
          }),
        },
      );
      const long = await get(longToken, "access_token", {
        grant_type: "ig_exchange_token",
        client_secret: config.appSecret,
        access_token: short.access_token,
      });
      const found = await get(maybeWrapped(account), `${VERSION}/me`, {
        fields: "user_id,username",
        access_token: long.access_token,
      });
      return {
        id: found.user_id,
        username: found.username,
        accessToken: long.access_token,
        expiresAt: new Date(Date.now() + long.expires_in * 1000),
      };
    },
  };
}
