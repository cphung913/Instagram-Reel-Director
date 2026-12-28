import { expect, test } from "@playwright/test";
import { makeClip } from "../support/media";
import { expectAccessible, startReel } from "./support";

test("takes are checked, chosen, and noticed when the script changes", async ({ page }) => {
  await startReel(page);
  await page.getByRole("link", { name: "Go to filming" }).click();
  const part = page.getByRole("main").locator("ol > li").first();
  await expect(page.getByText("0 of 3 parts have a take to use.")).toBeVisible();

  // The first piece is lost on the way and sent again.
  await page.route("**/clips/*?piece=0", (route) => route.abort(), { times: 1 });
  await part.getByLabel("Add a take").setInputFiles(await makeClip());
  await expect(part.getByText("Good to use")).toBeVisible({ timeout: 20_000 });
  await expect(part.getByText("In the reel")).toBeVisible();
  await expect(page.getByText("1 of 3 parts have a take to use.")).toBeVisible();

  await part.getByLabel("Add another take").setInputFiles(await makeClip({ sound: null }));
  await expect(part.getByText("Try again")).toBeVisible({ timeout: 20_000 });
  await expect(part.getByText("There is no sound.")).toBeVisible();
  await expectAccessible(page);
  await part.getByRole("button", { name: "Use it anyway" }).click();
  const second = part.getByRole("listitem").filter({ hasText: "Take 2" });
  await expect(second.getByText("In the reel")).toBeVisible();

  await page.getByRole("link", { name: "Script", exact: true }).click();
  await page.getByLabel("Say").first().fill("Something else");
  await page.getByRole("button", { name: "Save part 1" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  await page.getByText("Delete part 1").click();
  await expect(page.getByText("This also deletes its 2 takes.")).toBeVisible();

  // The home screen opens the reel where it was left.
  await page.goto("/");
  await page.getByRole("main").getByRole("listitem").getByRole("link").click();
  await expect(page).toHaveURL(/\/film$/);
  await expect(part.getByText("Script changed")).toHaveCount(2);
});

test("a take plays only for its owner", async ({ page, request }) => {
  await startReel(page);
  await page.getByRole("link", { name: "Go to filming" }).click();
  await page
    .getByLabel("Add a take")
    .first()
    .setInputFiles(await makeClip());
  const video = page.locator("video");
  await expect(video).toBeVisible({ timeout: 20_000 });
  const address = (await video.getAttribute("src"))!;
  const mine = await page.request.get(address, { headers: { range: "bytes=0-99" } });
  expect(mine.status()).toBe(206);
  expect((await mine.body()).length).toBe(100);
  expect((await request.get(address)).status()).toBe(404);
  const upload = await request.put(
    `/api/parts/${crypto.randomUUID()}/clips/${crypto.randomUUID()}?piece=0`,
    { data: "x" },
  );
  expect(upload.status()).toBe(401);
});

test("a file that isn't a video says so and offers another check", async ({ page }) => {
  await startReel(page);
  await page.getByRole("link", { name: "Go to filming" }).click();
  await page
    .getByLabel("Add a take")
    .first()
    .setInputFiles({ name: "note.mp4", mimeType: "video/mp4", buffer: Buffer.from("hello") });
  await expect(page.getByText("couldn't be read as a video")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Check it again" })).toBeVisible();
});
