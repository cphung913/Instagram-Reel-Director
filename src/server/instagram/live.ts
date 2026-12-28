import { z } from "zod";
import type { Instagram, PastReel, ReelResults } from "./types";

const GRAPH = "https://graph.instagram.com";
const VERSION = "v26.0";
const SCOPES = ["instagram_business_basic", "instagram_business_manage_insights"];

const METRICS = [
  "views",
  "reach",
  "likes",
  "comments",
  "shares",
  "saved",
  "ig_reels_avg_watch_time",
  "reels_skip_rate",
] as const satisfies (keyof ReelResults)[];

const shortToken = z.object({ access_token: z.string() });
/** Meta's docs show some answers wrapped in a list. Both forms are accepted. */
const maybeWrapped = <T extends z.ZodType>(answer: T) =>
  z.union([z.object({ data: z.array(answer).min(1) }).transform((v) => v.data[0]!), answer]);
const longToken = z.object({ access_token: z.string(), expires_in: z.number() });
// Text only: as a number, an ID this long would be rounded to someone else's.
const account = z.object({ user_id: z.string(), username: z.string() });

const media = z.object({
  data: z.array(
    z.object({
      id: z.string(),
      media_type: z.string(),
      permalink: z.string().optional(),
      timestamp: z.string(),
    }),
  ),
  paging: z
    .object({
      next: z.string().optional(),
      cursors: z.object({ after: z.string().optional() }).optional(),
    })
    .optional(),
});
const insight = z.object({
  data: z.array(
    z.object({
      values: z.array(z.object({ value: z.unknown() })).optional(),
      total_value: z.object({ value: z.unknown() }).optional(),
    }),
  ),
});

export class InstagramError extends Error {}

type Config = {
  appId: string;
  appSecret: string;
  appUrl: string;
  fetch?: typeof fetch;
  readingMs?: number;
};

export function liveInstagram(config: Config): Instagram {
  const send = config.fetch ?? fetch;
  /** For all of someone's reels together. What was read by then is used. */
  const readingMs = config.readingMs ?? 3 * 60 * 1000;
  const redirectUri = `${config.appUrl}/api/auth/instagram/callback`;

  async function call<T>(schema: z.ZodType<T>, url: string, init?: RequestInit): Promise<T> {
    // Messages name only the path: the query string can carry tokens.
    const where = new URL(url).pathname;
    const limits = [AbortSignal.timeout(30_000), init?.signal].filter((limit) => !!limit);
    const signal = AbortSignal.any(limits);
    let response: Response;
    try {
      response = await send(url, { ...init, signal });
    } catch {
      throw new InstagramError(`Instagram did not answer (${where})`);
    }
    if (!response.ok) throw new InstagramError(`Instagram said ${response.status} (${where})`);
    const parsed = schema.safeParse(await response.json().catch(() => null));
    if (!parsed.success) throw new InstagramError(`Unexpected answer from Instagram (${where})`);
    return parsed.data;
  }

  const get = <T>(
    schema: z.ZodType<T>,
    path: string,
    params: Record<string, string>,
    signal?: AbortSignal,
  ) => call(schema, `${GRAPH}/${path}?${new URLSearchParams(params)}`, { signal });

  /** Asked for one at a time, so a refused field can't hide the rest. */
  async function optional<T>(request: Promise<T>): Promise<T | undefined> {
    try {
      return await request;
    } catch (error) {
      if (error instanceof InstagramError) return undefined;
      throw error;
    }
  }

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

    async recentReels(accessToken, limit) {
      const deadline = AbortSignal.timeout(readingMs);
      const read = <T>(schema: z.ZodType<T>, path: string, params: Record<string, string>) =>
        get(schema, path, { ...params, access_token: accessToken }, deadline);
      const videos: z.output<typeof media>["data"] = [];
      let after: string | undefined;
      for (let page = 0; page < 10 && videos.length < limit; page++) {
        const answer = await read(media, `${VERSION}/me/media`, {
          fields: "id,media_type,permalink,timestamp",
          limit: "50",
          ...(after && { after }),
        });
        videos.push(...answer.data.filter((m) => m.media_type === "VIDEO"));
        after = answer.paging?.next && answer.paging.cursors?.after;
        if (!after) break;
      }

      const describe = async (video: (typeof videos)[number]): Promise<PastReel> => {
        const [caption, ...values] = await Promise.all([
          optional(
            read(z.object({ caption: z.string().optional() }), `${VERSION}/${video.id}`, {
              fields: "caption",
            }),
          ),
          ...METRICS.map((metric) =>
            optional(
              read(insight, `${VERSION}/${video.id}/insights`, {
                metric,
              }),
            ),
          ),
        ]);
        const results: ReelResults = {};
        METRICS.forEach((metric, i) => {
          const row = values[i]?.data[0];
          const value = row?.values?.[0]?.value ?? row?.total_value?.value;
          if (typeof value === "number") results[metric] = value;
        });
        return {
          id: video.id,
          postedAt: new Date(video.timestamp),
          permalink: video.permalink,
          caption: caption?.caption,
          results,
        };
      };

      const reels: PastReel[] = [];
      for (const video of videos.slice(0, limit)) reels.push(await describe(video));
      return reels;
    },
  };
}
