import { expect, test, type Page } from "@playwright/test";
import { expectAccessible, signInWithProfile } from "./support";

// Topics and ideas that start with "slow" take the stand-in for Gemini 4 seconds.
const soon = { timeout: 2500 };

const notice = (page: Page) => page.getByText("Still working on what you last asked for.");
const newIdeas = (page: Page) =>
  page.getByRole("region", { name: "New ideas" }).getByRole("listitem");

test("tabs open while ideas are being written", { tag: "@ideas" }, async ({ page }) => {
  await signInWithProfile(page, "slow cooking");
  await page.getByRole("button", { name: "Show five ideas" }).click();
  await expect(page.getByText("Thinking of ideas.")).toBeVisible();
  await page.getByRole("link", { name: "Reels", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Your reels" })).toBeVisible(soon);
  await expect(notice(page)).toBeVisible();
  await expectAccessible(page);

  await page.goBack();
  await expect(page.getByRole("heading", { name: "Pick an idea" })).toBeVisible();
  await expect(notice(page)).toBeVisible();
  await expect(newIdeas(page)).toHaveCount(5, { timeout: 10_000 });
  await expect(notice(page)).toBeHidden();
});

test("ideas show up by themselves after a reload", { tag: "@ideas" }, async ({ page }) => {
  await signInWithProfile(page, "slow cooking");
  await page.getByRole("button", { name: "Show five ideas" }).click();
  await expect(page.getByText("Thinking of ideas.")).toBeVisible();
  await page.reload();
  await expect(notice(page)).toBeVisible();
  await expect(newIdeas(page)).toHaveCount(5, { timeout: 10_000 });
  await expect(page.getByText("Your last request has finished.")).toBeVisible();
});

test(
  "leaving while a script is written doesn't pull the user back",
  { tag: ["@ideas", "@scripts"] },
  async ({ page }) => {
    await signInWithProfile(page);
    await page.getByLabel("What's the reel about?").fill("slow mornings");
    await page.getByRole("button", { name: "Film this" }).click();
    await expect(page.getByText("Working on it.")).toBeVisible();
    await page.getByRole("link", { name: "Profile" }).click();
    await expect(page.getByRole("heading", { name: "Your profile" })).toBeVisible(soon);
    await expect(page.getByText("Your last request has finished.")).toBeVisible({
      timeout: 10_000,
    });
    await expect(page.getByRole("heading", { name: "Your profile" })).toBeVisible();
    await page.getByRole("link", { name: "Reels", exact: true }).click();
    await expect(page.getByRole("link", { name: "slow mornings" })).toBeVisible();
  },
);
