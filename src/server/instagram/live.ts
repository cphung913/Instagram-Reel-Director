import { z } from "zod";
import { InstagramError, refused as refusedBy } from "./errors";
import type { Instagram, PastReel, ReelResults } from "./types";

const VERSION = "v26.0";
const GRAPH = `https://graph.facebook.com/${VERSION}`;

const METRICS = [
  ["views", "views"],
  ["reach", "reach"],
  ["likes", "likes"],
  ["comments", "comments"],
  ["shares", "shares"],
  ["saved", "saves"],
  ["ig_reels_avg_watch_time", "average watch time"],
  ["reels_skip_rate", "skip rate"],
] as const satisfies [keyof ReelResults, string][];

/** Without `expires_in` the token lasts until the user removes the app. */
const token = z.object({ access_token: z.string(), expires_in: z.number().optional() });
// Text only: as a number, an ID this long would be rounded to someone else's.
const accounts = z.object({ data: z.array(z.object({ id: z.string(), username: z.string() })) });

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

type Config = {
  appId: string;
  appSecret: string;
  /** Names the permissions and the redirect address saved in the Meta app. */
  loginConfigId: string;
  appUrl: string;
  fetch?: typeof fetch;
  readingMs?: number;
};

/** Meta's "Instagram API with Unified Login", the only one new Meta apps can use. */
export function liveInstagram(config: Config): Instagram {
  const send = config.fetch ?? fetch;
  /** For all of someone's reels together. What was read by then is used. */
  const readingMs = config.readingMs ?? 3 * 60 * 1000;
  const redirectUri = `${config.appUrl}/api/auth/instagram/callback`;

  async function call<T>(schema: z.ZodType<T>, url: string, init?: RequestInit): Promise<T> {
    // Messages name only the path: the query string can carry tokens.
    const { pathname: where, searchParams } = new URL(url);
    const secrets = ["client_secret", "code", "access_token"].flatMap((name) =>
      searchParams.getAll(name),
    );
    const limits = [AbortSignal.timeout(30_000), init?.signal].filter((limit) => !!limit);
    const signal = AbortSignal.any(limits);
    let response: Response;
    try {
      response = await send(url, { ...init, signal });
    } catch {
      throw new InstagramError(`Instagram did not answer (${where})`, "busy");
    }
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) throw refusedBy(response.status, body, where, secrets);
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new InstagramError(`Unexpected answer from Instagram (${where})`);
    return parsed.data;
  }

  const get = <T>(
    schema: z.ZodType<T>,
    path: string,
    params: Record<string, string>,
    signal?: AbortSignal,
  ) => call(schema, `${GRAPH}/${path}?${new URLSearchParams(params)}`, { signal });

  return {
    authorizeUrl(state, { popup }) {
      const params = new URLSearchParams({
        client_id: config.appId,
        config_id: config.loginConfigId,
        redirect_uri: redirectUri,
        response_type: "code",
        // Without this, someone signed in to Facebook is never offered Instagram.
        prompt: "login",
        state,
        ...(popup && { display: "popup" }),
      });
      return `https://www.facebook.com/dialog/oauth?${params}`;
    },

    async signIn(code) {
      const { access_token: accessToken, expires_in: seconds } = await get(
        token,
        "oauth/access_token",
        {
          client_id: config.appId,
          client_secret: config.appSecret,
          redirect_uri: redirectUri,
          code,
        },
      );
      const shared = await get(accounts, "me/assigned_instagram_accounts", {
        fields: "id,username",
        limit: "100",
        access_token: accessToken,
      });
      const expiresAt = seconds ? new Date(Date.now() + seconds * 1000) : null;
      return shared.data.map((account) => ({ ...account, accessToken, expiresAt }));
    },

    async recentReels({ id, accessToken }, limit) {
      const deadline = AbortSignal.timeout(readingMs);
      const read = <T>(schema: z.ZodType<T>, path: string, params: Record<string, string>) =>
        get(schema, path, { ...params, access_token: accessToken }, deadline);
      const videos: z.output<typeof media>["data"] = [];
      let after: string | undefined;
      let listedAll = false;
      for (let page = 0; page < 10 && videos.length < limit; page++) {
        const answer = await read(media, `${id}/media`, {
          fields: "id,media_type,permalink,timestamp",
          limit: "50",
          ...(after && { after }),
        });
        videos.push(...answer.data.filter((m) => m.media_type === "VIDEO"));
        after = answer.paging?.next && answer.paging.cursors?.after;
        if (!after) {
          listedAll = !answer.paging?.next && videos.length <= limit;
          break;
        }
      }

      const refused = new Set<string>();
      let problem: InstagramError | null = null;
      /** Asked for one at a time, so a refused field can't hide the rest. */
      const optional = async <T>(request: Promise<T>): Promise<T | undefined> => {
        try {
          return await request;
        } catch (error) {
          if (!(error instanceof InstagramError)) throw error;
          // A limit explains the most, because every request after it fails too.
          if (!problem || error.reason === "limit") problem = error;
          return undefined;
        }
      };
      const describe = async (video: (typeof videos)[number]): Promise<PastReel> => {
        const [caption, ...values] = await Promise.all([
          optional(
            read(z.object({ caption: z.string().optional() }), video.id, {
              fields: "caption",
            }),
          ),
          ...METRICS.map(([metric]) =>
            optional(
              read(insight, `${video.id}/insights`, {
                metric,
              }),
            ),
          ),
        ]);
        const results: ReelResults = {};
        if (!caption) refused.add("captions");
        METRICS.forEach(([metric, name], i) => {
          const row = values[i]?.data[0];
          const value = row?.values?.[0]?.value ?? row?.total_value?.value;
          if (typeof value === "number") results[metric] = value;
          else refused.add(name);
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
      return { reels, listedAll, refused: [...refused], problem };
    },
  };
}
