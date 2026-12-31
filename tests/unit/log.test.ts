import type { EventEmitter } from "node:events";
import { DrizzleQueryError } from "drizzle-orm";
import { expect, test, vi } from "vitest";
import { connect } from "@/db/client";
import { signInAccount } from "@/server/accounts";
import { logError } from "@/server/log";

test("a failed save is logged without what was being saved", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const { db, close } = connect("postgres://nobody@127.0.0.1:1/none");
  const account = { id: "178", username: "creator", accessToken: "token", expiresAt: new Date() };
  const error = await signInAccount(db, account, {
    allowed: ["178"],
    encryptionKey: "k".repeat(32),
  }).catch((e: unknown) => e);
  await close();
  expect(error).toBeInstanceOf(DrizzleQueryError);

  logError("Sign-in failed", new Error("wrapped", { cause: error }));
  const logged = log.mock.calls.flat().join(" ");
  expect(logged).toContain("Database error (ECONNREFUSED) in: insert into");
  expect(logged).toContain("wrapped");
  expect(logged).not.toMatch(/v1\.|creator|178/);
});

test("a lost database connection is logged without the connection itself", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const { db, close } = connect("postgres://nobody@127.0.0.1:1/none");
  const client = { password: "private" };
  (db as unknown as { $client: EventEmitter }).$client.emit(
    "error",
    Object.assign(new Error("gone"), { client }),
  );
  await close();
  expect(log.mock.lastCall).toEqual([
    "Database connection lost",
    expect.stringContaining("Error: gone"),
  ]);
});
