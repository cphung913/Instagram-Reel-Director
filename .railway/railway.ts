import { bucket, defineRailway, github, postgres, preserve, project, service } from "railway/iac";

// Applied by hand with `railway config apply`. See docs/deploy.md.
export default defineRailway(() => {
  const database = postgres("postgres");

  const media = bucket("media");
  const migrate = "node_modules/.bin/tsx src/db/migrate.ts";
  // checkSuites is Railway's "Wait for CI": nothing deploys from a red commit.
  const source = github("cphung913/Instagram-Reel-Director", {
    branch: "main",
    checkSuites: true,
  });
  const files = {
    BUCKET: "${{media.BUCKET}}",
    ENDPOINT: "${{media.ENDPOINT}}",
    REGION: "${{media.REGION}}",
    ACCESS_KEY_ID: "${{media.ACCESS_KEY_ID}}",
    SECRET_ACCESS_KEY: "${{media.SECRET_ACCESS_KEY}}",
  };

  const web = service("web", {
    source,
    build: { builder: "DOCKERFILE" },
    preDeploy: migrate,
    healthcheck: "/api/health",
    healthcheckTimeout: 120,
    // Time to finish the requests that are under way when a new version replaces this one.
    deploy: { drainingSeconds: 15 },
    env: {
      ...files,
      DATABASE_URL: database.env.DATABASE_URL,
      APP_URL: "https://${{RAILWAY_PUBLIC_DOMAIN}}",
      // Typed into Railway once and only kept there.
      SESSION_SECRET: preserve(),
      TOKEN_ENCRYPTION_KEY: preserve(),
      META_APP_ID: preserve(),
      META_APP_SECRET: preserve(),
      META_LOGIN_CONFIG_ID: preserve(),
      GEMINI_API_KEY: preserve(),
      ALLOWED_INSTAGRAM_IDS: preserve(),
    },
  });

  // The same image, doing the slow video work.
  const worker = service("worker", {
    source,
    build: { builder: "DOCKERFILE" },
    preDeploy: migrate,
    start: "node_modules/.bin/tsx src/worker.ts",
    // Time to hand unfinished work back when a new version replaces this one.
    deploy: { drainingSeconds: 15 },
    env: {
      ...files,
      DATABASE_URL: database.env.DATABASE_URL,
      GEMINI_API_KEY: "${{web.GEMINI_API_KEY}}",
    },
  });

  return project("reel-director", { resources: [database, media, web, worker] });
});
