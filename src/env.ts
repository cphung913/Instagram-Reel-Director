import { z } from "zod";

const optional = z
  .string()
  .optional()
  .transform((v) => v || undefined);

const schema = z
  .object({
    DATABASE_URL: z.string().min(1),
    APP_URL: z.url().transform((v) => v.replace(/\/$/, "")),
    SESSION_SECRET: z.string().min(32),
    FAKE_SERVICES: optional.transform((v) => v === "true"),
    TOKEN_ENCRYPTION_KEY: z.string().min(32),
    ALLOWED_INSTAGRAM_IDS: optional.transform((v) =>
      (v ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    ),
    INSTAGRAM_APP_ID: optional,
    INSTAGRAM_APP_SECRET: optional,
    ANTHROPIC_API_KEY: optional,
    /** Where files go when there is no bucket. */
    STORAGE_DIR: optional.transform((v) => v ?? ".data/storage"),
    // The names Railway gives a bucket's settings.
    BUCKET: optional,
    ENDPOINT: optional,
    REGION: optional,
    ACCESS_KEY_ID: optional,
    SECRET_ACCESS_KEY: optional,
    MAX_UPLOAD_MB: z.coerce.number().positive().default(500),
    RAILWAY_ENVIRONMENT_NAME: optional,
  })
  .superRefine((env, ctx) => {
    const issue = (path: string, message: string) =>
      ctx.addIssue({ code: "custom", path: [path], message });
    if (env.BUCKET)
      for (const key of ["ENDPOINT", "ACCESS_KEY_ID", "SECRET_ACCESS_KEY"] as const)
        if (!env[key]) issue(key, "is required with BUCKET");
    if (env.FAKE_SERVICES) {
      // Fake sign-in lets anyone in, so it must never reach a deployed app.
      if (env.RAILWAY_ENVIRONMENT_NAME)
        issue("FAKE_SERVICES", "cannot be used on a deployed environment");
      return;
    }
    for (const key of ["INSTAGRAM_APP_ID", "INSTAGRAM_APP_SECRET", "ANTHROPIC_API_KEY"] as const)
      if (!env[key]) issue(key, "is required unless FAKE_SERVICES=true");
    if (env.RAILWAY_ENVIRONMENT_NAME && !env.BUCKET)
      issue("BUCKET", "is required on Railway, where local files are lost on each deploy");
  });

export type Env = z.output<typeof schema>;

export function parseEnv(source: Record<string, string | undefined>): Env {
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
