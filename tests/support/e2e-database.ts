import { Client } from "pg";

// Run by playwright.config.ts before the website starts. Makes the browser tests' own database on
// first use. It is never wiped, because every test signs in as someone new.
const url = new URL(process.env.DATABASE_URL!);
const name = decodeURIComponent(url.pathname.slice(1));
url.pathname = "/postgres";
const client = new Client({ connectionString: url.toString() });
await client.connect();
const { rowCount } = await client.query("select 1 from pg_database where datname = $1", [name]);
if (!rowCount) await client.query(`create database ${client.escapeIdentifier(name)}`);
await client.end();
