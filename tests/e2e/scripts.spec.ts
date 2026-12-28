import { expect, test } from "@playwright/test";
import { expectAccessible, startReel } from "./support";

test("a script can be edited, rewritten, reordered and cut", async ({ page }) => {
  await startReel(page);
  const parts = page.getByRole("main").locator("ol > li");
  await expect(parts).toHaveCount(3);
  await expect(page.getByText("3 parts, about 13 seconds")).toBeVisible();
  await expectAccessible(page);

  await parts.nth(1).getByLabel("Say").fill("I work in blocks now.");
  await parts.nth(1).getByRole("button", { name: "Save part 2" }).click();
  await expect(parts.nth(1).getByText("Saved.")).toBeVisible();

  await parts.nth(2).getByLabel("Film").fill("Typed but not saved");
  await page.getByRole("button", { name: "Move part 2 up" }).click();
  await expect(parts.first().getByLabel("Say")).toHaveValue("I work in blocks now.");
  await expect(parts.nth(2).getByLabel("Film")).toHaveValue("Typed but not saved");

  await parts.first().getByText("Rewrite part 1").click();
  await parts.first().getByLabel("What should change?").fill("add a joke");
  await parts.first().getByRole("button", { name: "Rewrite", exact: true }).click();
  await expect(parts.first().getByLabel("Say")).toHaveValue("Rewritten: add a joke");

  await parts.nth(1).getByText("Delete part 2").click();
  await parts.nth(1).getByRole("button", { name: "Delete part" }).click();
  await expect(parts).toHaveCount(2);
  await page.reload();
  await expect(parts).toHaveCount(2);
  await expect(parts.first().getByLabel("Say")).toHaveValue("Rewritten: add a joke");
});

test("unfinished reels wait on the home screen until deleted", async ({ page }) => {
  await startReel(page, "My morning reset");
  await page.goto("/");
  await expect(page).toHaveURL(/\/reels$/);
  await expectAccessible(page);
  await page.getByRole("link", { name: "My morning reset" }).click();
  await page.getByText("Delete this reel").click();
  await page.getByRole("button", { name: "Delete reel" }).click();
  await expect(page.getByText("Nothing in progress")).toBeVisible();
});

test("a reel that isn't yours is not found", async ({ page, browser }) => {
  await startReel(page);
  const other = await (await browser.newContext()).newPage();
  await startReel(other, "Someone else's reel");
  const response = await page.goto(new URL(other.url()).pathname);
  expect(response!.status()).toBe(404);
});
