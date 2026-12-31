import { expect, test } from "@playwright/test";
import { answerSurvey, signIn, startReel } from "./support";

const scripts = /\/_next\/static\/.*\.js/;

test(
  "nothing typed is lost while the page is still loading",
  { tag: "@profile" },
  async ({ page }) => {
    await signIn(page);
    await page.route(scripts, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.continue();
    });
    await page.reload({ waitUntil: "commit" });
    await answerSurvey(page);
    await page.getByRole("button", { name: "Save and see ideas" }).click();
    await expect(page.getByRole("heading", { name: "Pick an idea" })).toBeVisible();
  },
);

test("a take can only be chosen once the page can send it", { tag: "@film" }, async ({ page }) => {
  await startReel(page);
  const input = page.getByLabel("Add a take").first();
  await expect(input).toBeEnabled();
  let load = () => {};
  const loaded = new Promise<void>((resolve) => (load = resolve));
  await page.route(scripts, async (route) => {
    await loaded;
    await route.continue();
  });
  await page.reload({ waitUntil: "commit" });
  await expect(input).toBeDisabled();
  load();
  await expect(input).toBeEnabled();
});
