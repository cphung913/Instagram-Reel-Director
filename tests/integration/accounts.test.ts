import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, expect, test } from "vitest";
import { connect } from "@/db/client";
import { users } from "@/db/schema";
import { allowedAccounts, findAllowedUser, signInAccount } from "@/server/accounts";
import { decrypt } from "@/server/crypto";
import { testDatabaseUrl } from "../support/database";

const { db, close } = connect(testDatabaseUrl);
afterAll(close);

const encryptionKey = "k".repeat(32);
const account = (id: string, accessToken = "first-token") => ({
  id,
  username: "someone",
  accessToken,
  expiresAt: new Date("2027-02-01T00:00:00Z"),
});
const find = (id: string) => db.query.users.findFirst({ where: eq(users.instagramId, id) });

test("a first sign-in saves the account with its token encrypted", async () => {
  const id = randomUUID();
  const userId = await signInAccount(db, account(id), { allowed: [id], encryptionKey });
  const user = await find(id);
  expect(user?.id).toBe(userId);
  expect(user?.accessTokenEncrypted).not.toContain("first-token");
  expect(decrypt(user!.accessTokenEncrypted, encryptionKey)).toBe("first-token");
});

test("signing in again keeps the account and replaces the token", async () => {
  const id = randomUUID();
  const options = { allowed: [id], encryptionKey };
  const first = await signInAccount(db, account(id), options);
  const second = await signInAccount(db, account(id, "second-token"), options);
  expect(second).toBe(first);
  expect(decrypt((await find(id))!.accessTokenEncrypted, encryptionKey)).toBe("second-token");
});

test.each([[["someone-else"]], [[]]])(
  "an account not on the list %j is not saved",
  async (allowed) => {
    const id = randomUUID();
    expect(await signInAccount(db, account(id), { allowed, encryptionKey })).toBeNull();
    expect(await find(id)).toBeUndefined();
  },
);

test("someone taken off the list is locked out", async () => {
  const id = randomUUID();
  const userId = (await signInAccount(db, account(id), { allowed: [id], encryptionKey }))!;
  expect((await findAllowedUser(db, userId, [id]))?.id).toBe(userId);
  expect(await findAllowedUser(db, userId, ["someone-else"])).toBeNull();
  expect(await findAllowedUser(db, randomUUID(), "anyone")).toBeNull();
});

test("a live app lets in only the accounts on its list, and nobody when it is empty", () => {
  const live = (ALLOWED_INSTAGRAM_IDS: string[]) =>
    allowedAccounts({ FAKE_SERVICES: false, ALLOWED_INSTAGRAM_IDS });
  expect(live(["1"])).toEqual(["1"]);
  expect(live([])).toEqual([]);
  for (const FAKE_SERVICES of ["all", "instagram"] as const)
    expect(allowedAccounts({ FAKE_SERVICES, ALLOWED_INSTAGRAM_IDS: [] })).toBe("anyone");
});
