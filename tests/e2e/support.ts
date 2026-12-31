import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

/** Signs in through the real sign-in addresses, as a new person each time. */
export async function signIn(page: Page) {
  const start = await page.request.get("/api/auth/instagram", { maxRedirects: 0 });
  const callback = new URL(start.headers().location!);
  callback.searchParams.set("code", randomUUID());
  await page.goto(callback.toString());
  return callback.toString();
}

/** Answers what has to be answered, and leaves the optional questions empty. */
export async function answerSurvey(page: Page) {
  for (const [question, answer] of [
    ["What do you want to make reels about?", "Desk habits"],
    ["What have you done yourself", "Worked from home for six years with two kids"],
    ["Who are your reels for?", "People working from home"],
    ["What do they ask", "How do I stop checking my phone?"],
    ["How do you talk", "Calm and practical"],
  ] as const)
    await page.getByLabel(question).fill(answer);
}

export async function signInWithProfile(page: Page) {
  await signIn(page);
  await answerSurvey(page);
  await page.getByRole("button", { name: "Save and see ideas" }).click();
  await expect(page.getByRole("heading", { name: "Pick an idea" })).toBeVisible();
}

export async function expectAccessible(page: Page) {
  // Next.js briefly takes the title away while a page refreshes after a form is sent.
  await expect(page).toHaveTitle(/./);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
}

/** Leaves the page on the filming step of a new three-part reel. */
export async function startReel(page: Page, idea = "Why I stopped using timers") {
  await signInWithProfile(page);
  await page.getByLabel("What's the reel about?").fill(idea);
  await page.getByRole("button", { name: "Film this" }).click();
  await expect(page.getByRole("heading", { level: 1, name: idea })).toBeVisible();
  await expect(page).toHaveURL(/\/film$/);
}

export async function editScript(page: Page) {
  await page.getByRole("link", { name: "Edit script" }).click();
  await expect(page.getByLabel("Say").first()).toBeVisible();
}
