import { z } from "zod";

const optional = z
  .string()
  .optional()
  .transform((v) => v || undefined);

type Issue = (path: string, message: string) => void;

/** What both the website and the worker need. */
const shared = {
  DATABASE_URL: z.string().min(1),
  /** Where files go when there is no bucket. */
  STORAGE_DIR: optional.transform((v) => v ?? ".data/storage"),
  // The names Railway gives a bucket's settings.
  BUCKET: optional,
  ENDPOINT: optional,
  REGION: optional,
  ACCESS_KEY_ID: optional,
  SECRET_ACCESS_KEY: optional,
  RAILWAY_ENVIRONMENT_NAME: optional,
  GEMINI_API_KEY: optional,
  /** Watches takes. A smaller model with a larger free limit, because every take counts. */
  GEMINI_CRITIQUE_MODEL: optional.transform((v) => v ?? "gemini-3.5-flash-lite"),
};

function checkBucket(env: Partial<Record<keyof typeof shared, string>>, issue: Issue) {
  if (env.BUCKET) {
    for (const key of ["ENDPOINT", "ACCESS_KEY_ID", "SECRET_ACCESS_KEY"] as const)
      if (!env[key]) issue(key, "is required with BUCKET");
  } else if (env.RAILWAY_ENVIRONMENT_NAME)
    issue("BUCKET", "is required on Railway, where local files are lost on each deploy");
}

/** Without a key a local copy still runs, and says so where Gemini is needed. */
function checkGemini(env: Partial<Record<keyof typeof shared, string>>, issue: Issue) {
  if (env.RAILWAY_ENVIRONMENT_NAME && !env.GEMINI_API_KEY)
    issue("GEMINI_API_KEY", "is required on a deployed environment");
}

/** The worker opens files from outside, so it is never given the app's other secrets. */
const workerSchema = z.object(shared).superRefine((env, ctx) => {
  const issue: Issue = (path, message) => ctx.addIssue({ code: "custom", path: [path], message });
  checkBucket(env, issue);
  checkGemini(env, issue);
});

const signInSettings = ["META_APP_ID", "META_APP_SECRET", "META_LOGIN_CONFIG_ID"] as const;

export const missingSignInSettings = (
  env: { FAKE_SERVICES: unknown } & { [key in (typeof signInSettings)[number]]?: string },
) => (env.FAKE_SERVICES ? [] : signInSettings.filter((key) => !env[key]));

const schema = z
  .object({
    ...shared,
    APP_URL: z.url().transform((v) => v.replace(/\/$/, "")),
    SESSION_SECRET: z.string().min(32),
    /** Swaps Instagram for a stand-in. Nothing stands in for Gemini. */
    FAKE_SERVICES: optional.transform((v) => v === "true" || v === "instagram"),
    TOKEN_ENCRYPTION_KEY: z.string().min(32),
    ALLOWED_INSTAGRAM_IDS: optional.transform((v) =>
      (v ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    ),
    META_APP_ID: optional,
    META_APP_SECRET: optional,
    META_LOGIN_CONFIG_ID: optional,
    /** Writes profiles, ideas and scripts. Each model has its own free limit. */
    GEMINI_MODEL: optional.transform((v) => v ?? "gemini-helium"),
    /** Set by Railway. The health check reports it, to tell which version is live. */
    RAILWAY_GIT_COMMIT_SHA: optional,
  })
  .superRefine((env, ctx) => {
    const issue = (path: string, message: string) =>
      ctx.addIssue({ code: "custom", path: [path], message });
    if (!env.FAKE_SERVICES) checkBucket(env, issue);
    checkGemini(env, issue);
    if (env.RAILWAY_ENVIRONMENT_NAME) {
      if (!env.APP_URL.startsWith("https://")) issue("APP_URL", "must start with https://");
      for (const key of ["SESSION_SECRET", "TOKEN_ENCRYPTION_KEY"] as const)
        if (env[key].includes("change-me")) issue(key, "is still the example value");
    }
    if (env.FAKE_SERVICES) {
      // Fake sign-in lets anyone in, so it must never reach a deployed app.
      if (env.RAILWAY_ENVIRONMENT_NAME)
        issue("FAKE_SERVICES", "cannot be used on a deployed environment");
      return;
    }
    // A local copy starts without these, and its front page says that sign-in isn't set up.
    if (env.RAILWAY_ENVIRONMENT_NAME)
      for (const key of missingSignInSettings(env)) issue(key, "is required to sign in");
  });

export type Env = z.output<typeof schema>;

export type WorkerEnv = z.output<typeof workerSchema>;
type Source = Record<string, string | undefined>;

export const parseEnv = (source: Source): Env => parse(schema, source);
export const parseWorkerEnv = (source: Source): WorkerEnv => parse(workerSchema, source);

function parse<Schema extends z.ZodType>(schema: Schema, source: Source): z.output<Schema> {
  const result = schema.safeParse(source);
  if (result.success) return result.data;
  const lines = result.error.issues.map((i) => `- ${i.path.join(".")} ${i.message}`);
  throw new Error(`Invalid environment:\n${lines.join("\n")}`);
}

let cached: Env | undefined;
/** Read lazily, so `next build` needs no secrets. */
export function env(): Env {
  return (cached ??= parseEnv(process.env));
}
