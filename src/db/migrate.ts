import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
const client = new Client({ connectionString: url });
await client.connect();
// The website and the worker deploy together, so only one may migrate at a time.
// Closing the connection gives the lock back.
await client.query("select pg_advisory_lock(727274)");
await migrate(drizzle(client), { migrationsFolder: "drizzle" });
await client.end();
console.log("Migrations applied");
