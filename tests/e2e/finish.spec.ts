import { expect, test } from "@playwright/test";
import { inspect, makeClip } from "../support/media";
import { editScript, expectAccessible, startReel } from "./support";

test(
  "from sign-in to a finished video",
  { tag: ["@core", "@finish"] },
  async ({ page, request }) => {
    test.slow(); // Prepares three takes and builds three times.
    await startReel(page, "My morning reset");
    const film = page.url();
    const tile = page.getByRole("listitem").filter({ hasText: "My morning reset" });
    await page.goto("/reels");
    await expect(tile.getByText("0 of 3 filmed")).toBeVisible();
    await page.goto(film);
    await page.getByRole("link", { name: "Finish", exact: true }).click();
    await expect(page.getByText("Parts 1, 2, and 3 still need a take.")).toBeVisible();
    await page.getByRole("link", { name: "Go to filming" }).click();

    const parts = page.getByRole("main").locator("ol > li");
    const clip = await makeClip();
    for (const part of await parts.all()) {
      await part.getByLabel("Add a take").setInputFiles(clip);
      await expect(part.getByLabel("Add another take")).toBeEnabled();
    }
    await expect(page.getByText("3 of 3 parts have a take to use.")).toBeVisible({
      timeout: 30_000,
    });
    await page.goto("/reels");
    await expect(tile.getByText("Ready to build")).toBeVisible();
    await expectAccessible(page);
    await tile.getByRole("link").click();
    await page.getByRole("button", { name: "Build reel" }).click();
    // The tests' worker has no speech model, and never leaves captions out by itself.
    await expect(page.getByText("Captions need a speech model")).toBeVisible({ timeout: 30_000 });
    await expectAccessible(page);
    await page.getByLabel("Add captions").uncheck();
    await page.getByRole("button", { name: "Try again" }).click();
    const video = page.locator("video");
    await expect(video).toBeVisible({ timeout: 30_000 });
    await expectAccessible(page);

    // Trying captions after all keeps the video that is there.
    await page.getByRole("button", { name: "Build it again with captions" }).click();
    await expect(page.getByText("Captions need a speech model")).toBeVisible({ timeout: 30_000 });
    await expect(video).toBeVisible();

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

    // The video stays as it was filmed when the script changes, and the page says so.
    const notice = page.getByText("The script of part 2 changed after you filmed it");
    await expect(notice).toHaveCount(0);
    await page.getByRole("link", { name: "Script", exact: true }).click();
    await page.getByLabel("Say").nth(1).fill("Something else");
    await page.getByRole("button", { name: "Save part 2" }).click();
    await expect(page.getByText("Saved.")).toBeVisible();
    await page.getByRole("link", { name: "Finish", exact: true }).click();
    await expect(notice).toBeVisible();
    await expect(page.locator("video")).toBeVisible();
    await expectAccessible(page);
    await page.getByRole("link", { name: "Film it again" }).click();
    await expect(page).toHaveURL(film);
  },
);

test("a phone gets its share menu, with the video in it", { tag: "@finish" }, async ({ page }) => {
  test.slow(); // Builds two videos.
  await page.addInitScript(() => {
    const shared: { name: string; type: string; size: number }[] = [];
    Object.assign(window, { shared });
    navigator.canShare = () => true;
    navigator.share = async ({ files } = {}) => {
      const { name, type, size } = files![0]!;
      shared.push({ name, type, size });
      if (shared.length === 1) throw new DOMException("Too late", "NotAllowedError");
    };
  });
  await startReel(page, "Short one");
  await editScript(page);
  for (const part of [3, 2]) {
    await page.getByText(`Delete part ${part}`).click();
    await page.getByRole("button", { name: "Delete part" }).click();
    await expect(page.getByText(`Delete part ${part}`)).toHaveCount(0);
  }
  await page.getByRole("link", { name: "Go to filming" }).click();
  await page.getByLabel("Add a take").setInputFiles(await makeClip());
  const film = page.url();
  await page.getByRole("link", { name: "Finish the reel" }).click({ timeout: 20_000 });
  await page.getByLabel("Add captions").uncheck();
  await page.getByRole("button", { name: "Build reel" }).click();
  await page.getByRole("button", { name: "Save or share" }).click({ timeout: 20_000 });
  // The phone refused, because fetching took too long after the tap. A second tap works.
  await page.getByRole("button", { name: "Open the share menu" }).click();
  const shared = () =>
    page.evaluate(() => (window as unknown as { shared: { size: number }[] }).shared);
  await expect.poll(async () => (await shared()).length).toBe(2);
  const old = (await shared())[1]!;
  expect(old).toMatchObject({ name: "short-one.mp4", type: "video/mp4" });
  expect(old.size).toBeGreaterThan(1000);

  // After a newer take takes its place and the reel is built again, the new video is shared.
  const finish = page.url();
  await page.goto(film);
  await expect(page.getByLabel("Add another take")).toBeEnabled();
  await page.getByLabel("Add another take").setInputFiles(await makeClip({ seconds: 2 }));
  const second = page.getByRole("heading", { name: "Take 2" }).locator("..");
  await expect(second.getByText("In the reel")).toBeVisible({ timeout: 20_000 });
  await page.goto(finish);
  await page.getByRole("button", { name: "Save or share" }).click();
  await page.getByRole("button", { name: "Open the share menu" }).click();
  const oldSource = (await page.locator("video").getAttribute("src"))!;
  await page.getByRole("button", { name: "Build it again", exact: true }).click();
  await page.getByRole("button", { name: "Save or share" }).click({ timeout: 20_000 });
  await expect.poll(async () => (await shared()).length).toBe(3);
  await expect(page.locator("video")).toHaveCount(1);
  await expect(page.locator("video")).not.toHaveAttribute("src", oldSource);
  const [, before, after] = await shared();
  expect(before).toEqual(old);
  expect(after!.size).toBeGreaterThan(old.size);
});
