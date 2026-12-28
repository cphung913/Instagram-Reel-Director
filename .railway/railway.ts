import { defineRailway, github, postgres, preserve, project, service } from "railway/iac";

// Applied by hand with `railway config apply`. See docs/deploy.md.
export default defineRailway(() => {
  const database = postgres("postgres");

  const web = service("web", {
    // checkSuites is Railway's "Wait for CI": nothing deploys from a red commit.
    source: github("cphung913/Instagram-Reel-Director", { branch: "main", checkSuites: true }),
    build: { builder: "DOCKERFILE" },
    preDeploy: "node_modules/.bin/tsx src/db/migrate.ts",
    healthcheck: "/api/health",
    healthcheckTimeout: 120,
    env: {
      DATABASE_URL: database.env.DATABASE_URL,
      APP_URL: "https://${{RAILWAY_PUBLIC_DOMAIN}}",
      // Typed into Railway once and only kept there.
      SESSION_SECRET: preserve(),
      TOKEN_ENCRYPTION_KEY: preserve(),
      INSTAGRAM_APP_ID: preserve(),
      INSTAGRAM_APP_SECRET: preserve(),
      ANTHROPIC_API_KEY: preserve(),
      ALLOWED_INSTAGRAM_IDS: preserve(),
    },
  });

  return project("reel-director", { resources: [database, web] });
});
