import { afterAll, beforeEach, expect, test, vi } from "vitest";
import { connect } from "@/db/client";
import { getPastReels, saveProfile } from "@/server/profiles";
import { testDatabaseUrl } from "../support/database";
import { fakeInstagram } from "../support/fake-instagram";
import { answers, createUser, encryptionKey } from "../support/users";

const { requireUser, revalidatePath } = vi.hoisted(() => ({
  requireUser: vi.fn(),
  revalidatePath: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("@/server/session", () => ({ requireUser }));
vi.mock("@/server/instagram", () => ({ instagram: () => fakeInstagram }));

const { db, close } = connect(testDatabaseUrl);
afterAll(close);

// A copy of the app without a Gemini key.
vi.stubEnv("DATABASE_URL", testDatabaseUrl);
vi.stubEnv("APP_URL", "http://localhost:3000");
vi.stubEnv("SESSION_SECRET", "s".repeat(32));
vi.stubEnv("TOKEN_ENCRYPTION_KEY", encryptionKey);
vi.stubEnv("GEMINI_API_KEY", "");
const { readReels } = await import("@/app/profile/actions");

beforeEach(() => revalidatePath.mockClear());

test("reading reels again for a confirmed profile needs no Gemini key", async () => {
  const user = await createUser(db);
  await saveProfile(db, user.id, answers);
  requireUser.mockResolvedValue(user);
  expect(await readReels()).toEqual({ done: "Read 3 recent reels." });
});

test("without a key the draft fails by name, and the page still shows the reels it read", async () => {
  const user = await createUser(db);
  requireUser.mockResolvedValue(user);
  expect((await readReels()).error).toContain("GEMINI_API_KEY");
  expect(await getPastReels(db, user.id)).toHaveLength(3);
  expect(revalidatePath).toHaveBeenCalledWith("/profile");
});

test("an account without reels is told that its answers are enough", async () => {
  requireUser.mockResolvedValue(await createUser(db));
  vi.spyOn(fakeInstagram, "recentReels").mockResolvedValueOnce({
    reels: [],
    listedAll: true,
    refused: [],
    problem: null,
  });
  const { done, error } = await readReels();
  expect(error).toBeUndefined();
  expect(done).toContain("Your ideas will come from your answers");
});
