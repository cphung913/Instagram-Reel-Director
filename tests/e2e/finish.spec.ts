import { expect, test } from "@playwright/test";
import { inspect, makeClip } from "../support/media";
import { expectAccessible, startReel } from "./support";

test("from sign-in to a finished video", async ({ page, request }) => {
  await startReel(page, "My morning reset");
  await page.getByRole("link", { name: "Finish", exact: true }).click();
  await expect(page.getByText("Parts 1, 2, and 3 still need a take.")).toBeVisible();
  await page.getByRole("link", { name: "Go to filming" }).click();

  const parts = page.getByRole("main").locator("ol > li");
  const clip = await makeClip();
  for (const part of await parts.all()) {
    await part.getByLabel("Add a take").setInputFiles(clip);
    await expect(part.getByLabel("Add another take")).toBeEnabled();
  }
  await expect(page.getByText("3 of 3 parts have a take to use.")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("link", { name: "Finish the reel" }).click();
  await page.getByRole("button", { name: "Build reel" }).click();
  const video = page.locator("video");
  await expect(video).toBeVisible({ timeout: 30_000 });
  await expectAccessible(page);

  const downloading = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("my-morning-reset.mp4");
  const { video: picture, seconds } = await inspect(await download.path());
  expect(picture).toMatchObject({ width: 1080, height: 1920 });
  expect(seconds).toBeCloseTo(3, 0);
  expect((await request.get((await video.getAttribute("src"))!)).status()).toBe(404);

  // Finished reels no longer wait on the home screen, but stay in the list.
  await page.goto("/");
  await expect(page).toHaveURL(/\/ideas$/);
  await page.goto("/reels");
  await page
    .getByRole("region", { name: "Finished" })
    .getByRole("link", { name: "My morning reset" })
    .click();
  await expect(page.locator("video")).toBeVisible();
});

test("a phone gets its share menu, with the video in it", async ({ page }) => {
  await page.addInitScript(() => {
    const shared: string[] = [];
    Object.assign(window, { shared });
    navigator.canShare = () => true;
    navigator.share = async ({ files } = {}) => {
      shared.push(`${files![0]!.name} ${files![0]!.type} ${files![0]!.size > 1000}`);
      if (shared.length === 1) throw new DOMException("Too late", "NotAllowedError");
    };
  });
  await startReel(page, "Short one");
  for (const part of [3, 2]) {
    await page.getByText(`Delete part ${part}`).click();
    await page.getByRole("button", { name: "Delete part" }).click();
    await expect(page.getByText(`Delete part ${part}`)).toHaveCount(0);
  }
  await page.getByRole("link", { name: "Film", exact: true }).click();
  await page.getByLabel("Add a take").setInputFiles(await makeClip());
  await page.getByRole("link", { name: "Finish the reel" }).click({ timeout: 20_000 });
  await page.getByRole("button", { name: "Build reel" }).click();
  await page.getByRole("button", { name: "Save or share" }).click({ timeout: 20_000 });
  // The phone refused, because fetching took too long after the tap. A second tap works.
  await page.getByRole("button", { name: "Open the share menu" }).click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { shared: string[] }).shared))
    .toEqual(Array(2).fill("short-one.mp4 video/mp4 true"));
});
