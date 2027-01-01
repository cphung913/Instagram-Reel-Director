import { expect, test, type Page } from "@playwright/test";
import { editScript, expectAccessible, signInWithProfile, startReel } from "./support";

// Topics and ideas that start with "slow" take the stand-in for Gemini 4 seconds.
const soon = { timeout: 2500 };

const notice = (page: Page) => page.getByText("Still working on what you last asked for.");
/** Until then the server may not know of the request, and a reload would call it off. */
const started = (page: Page) =>
  expect
    .poll(async () => (await page.request.get("/reels")).text())
    .toContain("Still working on what you last asked for.");

const newIdeas = (page: Page) =>
  page.getByRole("region", { name: "New ideas" }).getByRole("listitem");

test("tabs open while ideas are being written", { tag: "@ideas" }, async ({ page }) => {
  await signInWithProfile(page, "slow cooking");
  await page.getByRole("button", { name: "Show five ideas" }).click();
  await expect(page.getByText("Thinking of ideas.")).toBeVisible();
  await started(page);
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
  await started(page);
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
    await started(page);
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

/** Leaves during a rewrite, comes back, and expects these words once the part can be used again. */
async function comeBackDuringRewrite(page: Page, request: string, words: string) {
  await startReel(page);
  await editScript(page);
  const part = page.getByRole("main").locator("ol > li").first();
  const say = part.getByLabel("Say");
  await say.fill("My edit");
  await part.getByText("Rewrite part 1").click();
  await part.getByLabel("What should change?").fill(request);
  await part.getByRole("button", { name: "Rewrite", exact: true }).click();
  await started(page);
  await page.getByRole("link", { name: "Reels", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Your reels" })).toBeVisible(soon);

  await page.goBack();
  await expect(part.getByText("Working on it.")).toBeVisible();
  await expect(say).toBeDisabled();
  // The app asks a second time before it gives up, and each try here is slow.
  await expect(say).toBeEnabled({ timeout: 15_000 });
  await expect(say).toHaveValue(words);
  await expect(part.getByText("isn't saved yet")).toBeHidden();

  // What is typed from here on is saved on leaving, as always.
  await say.fill("Typed later");
  await page.getByRole("link", { name: "Reels", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Your reels" })).toBeVisible();
  await page.goBack();
  await page.reload();
  await expect(say).toHaveValue("Typed later");
  await expect(part.getByText("isn't saved yet")).toBeHidden();
}

test(
  "a part stays locked for someone who comes back while it is rewritten",
  { tag: "@scripts" },
  ({ page }) => comeBackDuringRewrite(page, "slow joke", "Rewritten: slow joke"),
);

test(
  "an edit counts as saved for someone who comes back to a rewrite that fails",
  { tag: "@scripts" },
  ({ page }) => comeBackDuringRewrite(page, "slow fail", "My edit"),
);
