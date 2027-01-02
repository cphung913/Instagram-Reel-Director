import { expect, test, type Page } from "@playwright/test";
import { makeClip } from "../support/media";
import { editScript, expectAccessible, startReel } from "./support";

test(
  "takes are checked, chosen, and noticed when the script changes",
  { tag: "@film" },
  async ({ page }) => {
    await startReel(page);
    const part = page.getByRole("main").locator("ol > li").first();
    await expect(page.getByText("0 of 3 parts have a take to use.")).toBeVisible();

    // The first piece is lost on the way and sent again.
    await page.route("**/clips/*?piece=0", (route) => route.abort(), { times: 1 });
    await part.getByLabel("Add a take").setInputFiles(await makeClip({ seconds: 2 }));
    await expect(part.getByText("Basic checks passed")).toBeVisible({ timeout: 20_000 });
    await expect(part.getByText("In the reel")).toBeVisible();
    await expect(page.getByText("1 of 3 parts have a take to use.")).toBeVisible();
    const feedback = part.getByRole("region", { name: "AI feedback on take 1" });
    await expect(feedback.getByText("Worth another take")).toBeVisible({ timeout: 20_000 });
    await expect(feedback.getByRole("listitem").first()).toContainText(
      "Hook: Film again (at 0:01)You look for the button before you speak.Try this: Start on your first word.",
    );
    // The AI's verdict is advice, so the take stays in the reel.
    await expect(part.getByText("In the reel")).toBeVisible();

    await part.getByLabel("Add another take").setInputFiles(await makeClip({ sound: null }));
    await expect(part.getByText("Try again")).toBeVisible({ timeout: 20_000 });
    await expect(part.getByText("There is no sound.")).toBeVisible();
    await expectAccessible(page);
    await part.getByRole("button", { name: "Use it anyway" }).click();
    const second = part.getByRole("listitem").filter({ hasText: "Take 2" });
    await expect(second.getByText("In the reel")).toBeVisible();

    await editScript(page);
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
  },
);

test("a take plays only for its owner", { tag: "@film" }, async ({ page, request }) => {
  await startReel(page);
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

test(
  "a file that isn't a video says so and offers another check",
  { tag: "@film" },
  async ({ page }) => {
    await startReel(page);
    await page
      .getByLabel("Add a take")
      .first()
      .setInputFiles({ name: "note.mp4", mimeType: "video/mp4", buffer: Buffer.from("hello") });
    await expect(page.getByText("couldn't be read as a video")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("button", { name: "Check it again" })).toBeVisible();
  },
);

test(
  "a take that AI couldn't watch says why, stays usable and offers another try",
  { tag: "@film" },
  async ({ page }) => {
    await startReel(page);
    // The network stand-in turns down the part without words.
    const part = page.getByRole("main").locator("ol > li").nth(2);
    await part.getByLabel("Add a take").setInputFiles(await makeClip());
    await expect(part.getByText("Gemini didn't answer.")).toBeVisible({ timeout: 20_000 });
    await expect(part.getByText("In the reel")).toBeVisible();
    await part.getByRole("button", { name: "Get AI feedback" }).click();
    await expect(part.getByText("AI is watching this take.")).toBeVisible();
    await expect(part.getByText("Gemini didn't answer.")).toBeVisible({ timeout: 20_000 });
  },
);

test(
  "takes that aren't needed fold away, and can be deleted one by one",
  { tag: "@film" },
  async ({ page }) => {
    await startReel(page);
    const part = page.getByRole("main").locator("ol > li").first();
    const take = (number: number) =>
      part.locator(".take").filter({ has: page.getByText(`Take ${number}`, { exact: true }) });
    await part.getByLabel("Add a take").setInputFiles(await makeClip());
    await expect(take(1).getByText("In the reel")).toBeVisible({ timeout: 20_000 });
    // A take that plays isn't folded away when the next one is ready.
    const play = (video: HTMLVideoElement) => {
      video.muted = video.loop = true;
      return video.play();
    };
    await take(1).locator("video").evaluate(play);
    await part.getByLabel("Add another take").setInputFiles(await makeClip());
    await expect(take(2).getByText("In the reel")).toBeVisible({ timeout: 20_000 });
    await expect(take(1).locator("video")).toBeVisible();

    // Ends the playing. A pause doesn't last in the WebKit that runs these tests.
    await page.reload();
    await expect(take(2).locator("video")).toBeVisible();
    await expect(take(1).locator("video")).toBeHidden();
    await expect(take(1).getByText("Basic checks passed")).toBeVisible();
    await expectAccessible(page);
    await take(1).getByText("Take 1", { exact: true }).click();
    await expect(take(1).locator("video")).toBeVisible();
    // It folds by itself once another take replaces it.
    for (const number of [1, 2]) {
      await take(number).getByRole("button", { name: "Use this take" }).click();
      await expect(take(number).getByText("In the reel")).toBeVisible();
    }
    await expect(take(1).locator("video")).toBeHidden();

    const deleteTake = async (number: number) => {
      await take(number).getByText(`Delete take ${number}`).click();
      await expect(take(number).getByText("It can't be undone.")).toBeVisible();
      await take(number).getByRole("button", { name: "Delete take" }).click();
    };
    // The take before it is used instead.
    await deleteTake(2);
    await expect(part.locator(".take")).toHaveCount(1);
    await expect(take(1).getByText("In the reel")).toBeVisible();
    await deleteTake(1);
    await expect(part.locator(".take")).toHaveCount(0);
    await expect(page.getByText("0 of 3 parts have a take to use.")).toBeVisible();
  },
);

/** Holds back the first piece of every upload until it is let go. */
async function holdUploads(page: Page) {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/clips/*?piece=0", async (route) => {
    await held;
    await route.continue();
  });
  return release;
}

test("an upload stays in view on other pages and on return", { tag: "@film" }, async ({ page }) => {
  await startReel(page);
  const film = page.url();
  const part = page.getByRole("main").locator("ol > li").first();
  const release = await holdUploads(page);
  await part.getByLabel("Add a take").setInputFiles(await makeClip());
  await expect(part.getByRole("progressbar", { name: "Upload" })).toBeVisible();

  await page.getByRole("link", { name: "Ideas", exact: true }).click();
  const elsewhere = page.getByRole("list", { name: "Uploads" });
  await expect(elsewhere).toContainText(
    "Uploading a take for part 1 of “Why I stopped using timers”",
  );
  await expectAccessible(page);

  await elsewhere.getByRole("link").click();
  await expect(page).toHaveURL(film);
  await expect(part.getByRole("progressbar", { name: "Upload" })).toBeVisible();
  await expect(part.getByLabel("Add a take")).toBeDisabled();
  await expect(elsewhere).toBeHidden();

  // It also arrives when another page is open. Until then the browser warns before closing the tab.
  await page.getByRole("link", { name: "Ideas", exact: true }).click();
  await expect(elsewhere).toBeVisible();
  const closesQuietly = () =>
    page.evaluate(() => dispatchEvent(new Event("beforeunload", { cancelable: true })));
  expect(await closesQuietly()).toBe(false);
  release();
  await expect(elsewhere).toBeHidden();
  expect(await closesQuietly()).toBe(true);
  await page.goBack();
  await expect(part.getByText("Take 1", { exact: true })).toBeVisible();
});

test("an upload that fails on another page says so there", { tag: "@film" }, async ({ page }) => {
  await startReel(page);
  const part = page.getByRole("main").locator("ol > li").first();
  let refuse = () => {};
  const held = new Promise<void>((resolve) => (refuse = resolve));
  await page.route("**/clips/*?piece=0", async (route) => {
    await held;
    await route.fulfill({ status: 400, json: { error: "That piece isn't expected." } });
  });
  await part.getByLabel("Add a take").setInputFiles(await makeClip());
  await page.getByRole("link", { name: "Ideas", exact: true }).click();
  const elsewhere = page.getByRole("list", { name: "Uploads" });
  await expect(elsewhere).toContainText("Uploading a take");
  refuse();
  await expect(elsewhere.getByRole("alert")).toContainText(
    "didn't upload. That piece isn't expected.",
  );
  await expectAccessible(page);
  await elsewhere.getByRole("link", { name: "Go to filming" }).click();
  await expect(part.getByRole("alert")).toHaveText("That piece isn't expected.");
  await page.getByRole("link", { name: "Ideas", exact: true }).click();
  await elsewhere.getByRole("button", { name: "Dismiss" }).click();
  await expect(elsewhere).toBeHidden();
});

test(
  "an upload for a part that was deleted says so on the filming page",
  { tag: "@film" },
  async ({ page }) => {
    await startReel(page);
    const release = await holdUploads(page);
    const parts = page.getByRole("main").locator("ol > li");
    await parts
      .nth(2)
      .getByLabel("Add a take")
      .setInputFiles(await makeClip());
    await editScript(page);
    await page.getByText("Delete part 3").click();
    await parts.nth(2).getByRole("button", { name: "Delete part" }).click();
    await expect(parts).toHaveCount(2);
    await page.getByRole("link", { name: "Go to filming" }).click();
    await expect(page).toHaveURL(/\/film$/);
    const uploads = page.getByRole("list", { name: "Uploads" });
    await expect(uploads).toContainText("Uploading a take for part 3");
    release();
    await expect(uploads.getByRole("alert")).toContainText("That part no longer exists.");
  },
);
