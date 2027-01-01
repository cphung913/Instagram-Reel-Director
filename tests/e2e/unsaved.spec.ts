import { expect, test, type Locator, type Page } from "@playwright/test";
import { answerSurvey, editScript, signIn, signInWithProfile, startReel } from "./support";

const firstPart = (page: Page) => page.getByRole("main").locator("ol > li").first();

/** Whether all of it can be seen, above the tabs that cover the bottom of a phone. */
const inSight = (message: Locator) =>
  message.evaluate((element) => {
    const { left, width, top, bottom } = element.getBoundingClientRect();
    const seen = (y: number) => element.contains(document.elementFromPoint(left + width / 2, y));
    return seen(top + 2) && seen(bottom - 2);
  });

test("going to filming saves what was typed", { tag: "@scripts" }, async ({ page }) => {
  await startReel(page);
  await editScript(page);
  await page.getByLabel("Say").first().fill("My own first line");
  await page.getByLabel("Say").nth(1).fill("My own second line");
  await page.getByRole("link", { name: "Go to filming" }).click();
  await expect(page).toHaveURL(/\/film$/);
  await expect(page.getByText("My own first line")).toBeVisible();
  await expect(page.getByText("My own second line")).toBeVisible();
});

test(
  "typing that can't be saved keeps you on the page once, and waits for you after that",
  { tag: "@scripts" },
  async ({ page }) => {
    await startReel(page);
    await editScript(page);
    const part = firstPart(page);
    await part.getByLabel("Say").fill("");
    await part.getByLabel("Film").fill("");
    await page.getByRole("link", { name: "Go to filming" }).click();
    await expect(part.getByRole("alert")).toContainText("Write what to say");
    await expect(page.getByText("Tap again to leave")).toBeVisible();
    await expect(page).not.toHaveURL(/\/film$/);

    await page.getByRole("link", { name: "Go to filming" }).click();
    await expect(page).toHaveURL(/\/film$/);
    await editScript(page);
    await expect(part.getByLabel("Say")).toHaveValue("");
    await expect(part.getByText("isn't saved yet")).toBeVisible();
    await part.getByLabel("Say").fill("Better");
    await part.getByRole("button", { name: "Save part 1" }).click();
    await expect(part.getByText("Saved.")).toBeVisible();
    await page.reload();
    await expect(part.getByLabel("Say")).toHaveValue("Better");
    await expect(part.getByText("isn't saved yet")).toBeHidden();
  },
);

test(
  "typing survives a reload and the back button, and can't replace a newer edit",
  { tag: "@scripts" },
  async ({ page }) => {
    await startReel(page);
    await editScript(page);
    const part = firstPart(page);
    await part.getByLabel("Say").fill("Typed before the reload");
    await page.reload();
    await expect(part.getByLabel("Say")).toHaveValue("Typed before the reload");
    await page.goBack();
    await expect(page).toHaveURL(/\/film$/);

    const other = await page.context().newPage();
    await other.goto(page.url());
    await editScript(other);
    await other.getByLabel("Say").first().fill("From the other tab");
    await other.getByRole("button", { name: "Save part 1" }).click();
    await expect(other.getByText("Saved.")).toBeVisible();

    await page.goForward();
    await expect(part.getByLabel("Say")).toHaveValue("Typed before the reload");
    await part.getByRole("button", { name: "Save part 1" }).click();
    await expect(part.getByRole("alert")).toContainText("changed somewhere else");
  },
);

test("an unfinished survey is still there later", { tag: "@profile" }, async ({ page }) => {
  await signIn(page);
  const topics = page.getByLabel("What do you want to make reels about?");
  await topics.fill("Desk habits");
  await page.getByRole("link", { name: "Reels" }).click();
  await expect(page.getByText("Tap again to leave")).toBeVisible();
  await page.getByRole("link", { name: "Reels" }).click();
  await expect(page).toHaveURL(/\/reels$/);
  await page.getByRole("link", { name: "Profile" }).click();
  await expect(topics).toHaveValue("Desk habits");
});

test("leaving a finished survey saves the changes", { tag: "@profile" }, async ({ page }) => {
  await signInWithProfile(page);
  await page.getByRole("link", { name: "Profile" }).click();
  const topics = page.getByLabel("What do you want to make reels about?");
  await expect(topics).toHaveValue("Desk habits");
  await expect(page.getByText("isn't saved yet")).toBeHidden();
  await topics.fill("Desk habits and planning");
  await page.getByRole("link", { name: "Reels" }).click();
  await expect(page).toHaveURL(/\/reels$/);
  const other = await page.context().newPage();
  await other.goto("/profile");
  await expect(other.getByLabel("What do you want to make reels about?")).toHaveValue(
    "Desk habits and planning",
  );
});

test(
  "the answer to a save shows up where you are looking",
  { tag: ["@scripts", "@profile"] },
  async ({ page }) => {
    await startReel(page);
    await editScript(page);
    await page.setViewportSize({ width: 390, height: 420 });
    const part = firstPart(page);
    const save = part.getByRole("button", { name: "Save part 1" });
    /** Puts the button at the bottom edge, just above the tabs. */
    const toBottom = () =>
      save.evaluate((button) => {
        const gap = innerHeight - 70 - button.getBoundingClientRect().bottom;
        window.scrollBy(0, -gap);
      });
    await part.getByLabel("Say").fill("Shorter");
    await toBottom();
    await save.click();
    await expect(part.getByText("Saved.")).toBeVisible();
    await expect.poll(() => inSight(part.getByText("Saved."))).toBe(true);

    await part.getByLabel("Say").fill("");
    await part.getByLabel("Film").fill("");
    await toBottom();
    await save.click();
    await expect(part.getByRole("alert")).toBeVisible();
    await expect.poll(() => inSight(part.getByRole("alert"))).toBe(true);
  },
);

test(
  "only pressing Save replaces a newer edit, and that edit can be looked at first",
  { tag: "@scripts" },
  async ({ page }) => {
    await startReel(page);
    await editScript(page);
    const part = firstPart(page);
    const save = page.getByRole("button", { name: "Save part 1" });
    await part.getByLabel("Say").fill("Mine");
    const other = await page.context().newPage();
    await other.goto(page.url());
    await other.getByLabel("Say").first().fill("Newer");
    await other.getByRole("button", { name: "Save part 1" }).click();
    await expect(other.getByText("Saved.")).toBeVisible();

    await save.click();
    await expect(part.getByRole("alert")).toContainText("changed somewhere else");
    await page.getByRole("link", { name: "Go to filming" }).click();
    await expect(page.getByText("Tap again to leave")).toBeVisible();
    await part.getByLabel("Say").fill("Mine again");
    await page.getByRole("link", { name: "Go to filming" }).click();
    await expect(page.getByText("Tap again to leave")).toBeVisible();
    await other.reload();
    await expect(other.getByLabel("Say").first()).toHaveValue("Newer");

    // A Save that is refused for another reason doesn't change that.
    await part.getByLabel("Say").fill("");
    await part.getByLabel("Film").fill("");
    await save.click();
    await expect(part.getByRole("alert")).toContainText("Write what to say");
    await part.getByLabel("Say").fill("Mine once more");
    await page.getByRole("link", { name: "Go to filming" }).click();
    await expect(page.getByText("Tap again to leave")).toBeVisible();

    await part.getByRole("button", { name: "Drop what I typed" }).click();
    await expect(page.getByText("Tap again to leave")).toBeHidden();
    await expect(part.getByLabel("Say")).toHaveValue("Newer");
    await expect(part.getByRole("alert")).toBeHidden();
    await page.reload();
    await expect(part.getByLabel("Say")).toHaveValue("Newer");
    await part.getByLabel("Say").fill("Newest");
    await save.click();
    await expect(part.getByText("Saved.")).toBeVisible();
  },
);

test(
  "the warning about leaving goes away once the typing is saved",
  { tag: "@scripts" },
  async ({ page, context }) => {
    await startReel(page);
    await editScript(page);
    const part = firstPart(page);
    await part.getByLabel("Say").fill("Mine");
    await context.setOffline(true);
    await page.getByRole("link", { name: "Go to filming" }).click();
    await expect(page.getByText("Tap again to leave")).toBeVisible();
    await context.setOffline(false);
    await part.getByRole("button", { name: "Save part 1" }).click();
    await expect(part.getByText("Saved.")).toBeVisible();
    await expect(page.getByText("Tap again to leave")).toBeHidden();
  },
);

test(
  "a link tapped while the survey saves leads where it says",
  { tag: "@profile" },
  async ({ page }) => {
    await signIn(page);
    await answerSurvey(page);
    await page.route("**/profile", async (route) => {
      if (route.request().method() === "POST")
        await new Promise((resolve) => setTimeout(resolve, 1000));
      await route.continue();
    });
    await page.getByRole("button", { name: "Save and see ideas" }).click();
    await page.getByRole("link", { name: "Reels" }).click();
    await expect(page.getByText("Nothing in progress")).toBeVisible();
    await page.getByRole("link", { name: "Profile" }).click();
    await expect(page.getByRole("heading", { name: "Your profile" })).toBeVisible();
  },
);
