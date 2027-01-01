import { expect, test } from "@playwright/test";
import { answerSurvey, expectAccessible, signIn, signInWithProfile } from "./support";

const topics = "What do you want to make reels about?";

test(
  "an answer without detail is sent back and kept, then ideas say what the reel is about",
  { tag: ["@profile", "@ideas"] },
  async ({ page }) => {
    await signIn(page);
    await answerSurvey(page);
    const background = page.getByLabel("What have you done yourself");
    await background.fill("I have a desk");
    await page.getByRole("button", { name: "Save and see ideas" }).click();
    await expect(page.getByText("Please say a bit more under")).toBeVisible();
    await expect(background).toHaveValue("I have a desk");
    await background.fill("Worked from home for six years");
    await page.getByRole("button", { name: "Save and see ideas" }).click();
    await page.getByRole("button", { name: "Show five ideas" }).click();
    await expect(page.getByText("Sample story number 1", { exact: true })).toBeVisible();
  },
);

test(
  "past reels draft a profile, and the creator corrects it",
  { tag: "@profile" },
  async ({ page }) => {
    await signIn(page);
    await expect(
      page.getByRole("heading", { name: "Tell us what to base ideas on" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Read my reels" }).click();
    await expect(page.getByText("Read 3 recent reels.")).toBeVisible();
    await expect(page.getByText(/didn't come through from Instagram: reach, likes/)).toBeVisible();
    await expect(page.getByText("48,200 views")).toBeVisible();
    await expect(page.getByLabel(topics)).toHaveValue(/desk habits/);
    await expectAccessible(page);

    await answerSurvey(page);
    await page.getByLabel(topics).fill("Chess openings");
    await page.getByRole("button", { name: "Save and see ideas" }).click();
    await expect(page.getByRole("heading", { name: "Pick an idea" })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("heading", { name: "Your profile" })).toBeVisible();
    await expect(page.getByLabel(topics)).toHaveValue("Chess openings");
  },
);

test("typing survives a draft that arrives meanwhile", { tag: "@profile" }, async ({ page }) => {
  await signIn(page);
  await page.getByLabel(topics).fill("My own words");
  await page.getByRole("button", { name: "Read my reels" }).click();
  await expect(page.getByLabel("How do you talk")).toHaveValue(/Calm/);
  await expect(page.getByLabel(topics)).toHaveValue("My own words");
});

test(
  "a dropped connection says so and keeps what was typed",
  { tag: "@profile" },
  async ({ page }) => {
    await signInWithProfile(page);
    await page.getByLabel("What's the reel about?").fill("Why I stopped using timers");
    await page.route("**/ideas", (route) => route.abort());
    await page.getByRole("button", { name: "Save idea" }).click();
    await expect(page.getByText("The connection dropped.")).toBeVisible();
    await expect(page.getByLabel("What's the reel about?")).toHaveValue(
      "Why I stopped using timers",
    );
  },
);

test("accepts and rejects shape the next ideas", { tag: "@ideas" }, async ({ page }) => {
  await signInWithProfile(page);
  await page.getByRole("button", { name: "Show five ideas" }).click();
  const cards = page.getByRole("region", { name: "New ideas" }).getByRole("listitem");
  await expect(cards).toHaveCount(5);
  await expectAccessible(page);

  const hook = await cards.first().getByRole("heading").innerText();
  await cards.first().getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("region", { name: "Saved ideas" })).toContainText(hook);
  await expect(cards).toHaveCount(4);
  await cards.first().getByLabel("Why? (optional)").fill("Too salesy");
  await cards.first().getByLabel("Why? (optional)").press("Enter");
  await cards.first().getByRole("button", { name: "Reject" }).click();
  await expect(cards).toHaveCount(3);

  await page.getByRole("button", { name: "Show five more" }).click();
  await expect(cards).toHaveCount(8);
  await expect(page.getByText(`Close to "${hook}"`).first()).toBeVisible();
  await page.getByRole("link", { name: "Profile" }).click();
  await expect(page.getByLabel("Your taste so far")).toHaveValue(`Liked: ${hook}`);
});

test("choosing a new idea goes straight to filming it", { tag: "@ideas" }, async ({ page }) => {
  await signInWithProfile(page);
  await page.getByRole("button", { name: "Show five ideas" }).click();
  const card = page.getByRole("region", { name: "New ideas" }).getByRole("listitem").first();
  const hook = await card.getByRole("heading").innerText();
  await card.getByRole("button", { name: "Film this" }).click();
  await expect(page).toHaveURL(/\/film$/);
  await expect(page.getByRole("heading", { level: 1, name: hook })).toBeVisible();
  await expect(page.getByLabel("Add a take").first()).toBeEnabled();

  // It counts as accepted, and its saved idea leads back to the same reel.
  const film = page.url();
  await page.getByRole("link", { name: "Ideas" }).click();
  const saved = page.getByRole("region", { name: "Saved ideas" }).getByRole("listitem");
  await expect(saved).toHaveText(new RegExp(hook));
  await saved.getByRole("link", { name: "Open reel" }).click();
  await expect(page).toHaveURL(film);
});

test("a saved idea can be filmed later", { tag: "@ideas" }, async ({ page }) => {
  await signInWithProfile(page);
  await page.getByLabel("What's the reel about?").fill("Why I stopped using timers");
  await page.getByRole("button", { name: "Save idea" }).click();
  const saved = page.getByRole("region", { name: "Saved ideas" });
  await saved.getByRole("button", { name: "Film this" }).click();
  await expect(page).toHaveURL(/\/film$/);
});

test("a typed idea is saved, and can be deleted", { tag: "@ideas" }, async ({ page }) => {
  await signInWithProfile(page);
  await page.getByLabel("What's the reel about?").fill("Why I stopped using timers");
  await page.getByRole("button", { name: "Save idea" }).click();
  const saved = page.getByRole("region", { name: "Saved ideas" });
  await expect(saved).toContainText("stopped using timers");
  await saved.getByText("Delete", { exact: true }).click();
  await expectAccessible(page);
  await saved.getByRole("button", { name: "Delete idea" }).click();
  await expect(saved).toHaveText(/Ideas you save, film or type are kept here/);
});

test(
  "deleting the account signs out and forgets everything",
  { tag: "@account" },
  async ({ page }) => {
    await signInWithProfile(page);
    await page.getByRole("link", { name: "Profile" }).click();
    await page.getByText("Delete account").click();
    await page.getByRole("button", { name: "Delete everything" }).click();
    await expect(page.getByRole("link", { name: "Continue with Instagram" })).toBeVisible();
  },
);
