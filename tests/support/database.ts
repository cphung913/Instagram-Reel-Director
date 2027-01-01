import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { connect } from "@/db/client";

export const testDatabaseUrl =
  process.env.TEST_DATABASE_URL ?? "postgres://reel:reel@localhost:5432/reel_test";

/** Rebuilds the test database from the migrations before the tests run. */
export default async function setup() {
  if (!new URL(testDatabaseUrl).pathname.endsWith("_test"))
    throw new Error("The test database's name must end in _test, because it is wiped");
  const { db, close } = connect(testDatabaseUrl);
  await db.execute(sql`drop schema public cascade`);
  await db.execute(sql`drop schema if exists drizzle cascade`);
  await db.execute(sql`create schema public`);
  await migrate(db, { migrationsFolder: "drizzle" });
  await close();
}

/** A database of its own, for a test whose worker must not take the jobs of other tests. */
export async function separateDatabase(name: string) {
  const url = new URL(testDatabaseUrl);
  url.pathname = `/reel_${name}_test`;
  const admin = connect(testDatabaseUrl);
  const drop = sql.raw(`drop database if exists reel_${name}_test with (force)`);
  await admin.db.execute(drop);
  await admin.db.execute(sql.raw(`create database reel_${name}_test`));
  const { db, close } = connect(url.href);
  await migrate(db, { migrationsFolder: "drizzle" });
  return {
    url: url.href,
    db,
    async remove() {
      await close();
      await admin.db.execute(drop);
      await admin.close();
    },
  };
}
