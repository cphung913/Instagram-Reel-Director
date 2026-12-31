import { expect, test, type Page } from "@playwright/test";
import { expectAccessible, startReel } from "./support";

test("the home page loads and is accessible", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Reel Director" })).toBeVisible();
  await expectAccessible(page);
});

test("the health check answers", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.ok()).toBe(true);
  expect(await response.json()).toMatchObject({
    status: "ok",
    version: expect.stringMatching(/./),
  });
});

test("pages can't be framed by other sites and don't name the server", async ({ request }) => {
  const headers = (await request.get("/")).headers();
  expect(headers).toMatchObject({
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "same-origin",
  });
  expect(headers["x-powered-by"]).toBeUndefined();
});

test("the menu shows where you are, also inside a reel", async ({ page }) => {
  await startReel(page);
  const menu = page.getByRole("navigation", { name: "Main" });
  await expect(menu.getByRole("link", { name: "Reels" })).toHaveAttribute("aria-current", "true");
  await menu.getByRole("link", { name: "Ideas" }).click();
  await expect(menu.getByRole("link", { name: "Ideas" })).toHaveAttribute("aria-current", "page");
  await expect(menu.locator("[aria-current]")).toHaveCount(1);
});

test("every screen fits and is accessible in dark mode", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  await expectFits(page);
  await startReel(page);
  const reel = page.url();
  for (const path of ["/profile", "/ideas", "/reels", reel, `${reel}/film`, `${reel}/finish`]) {
    await page.goto(path);
    await expectFits(page);
  }
});

async function expectFits(page: Page) {
  await expectAccessible(page);
  const extra = () => document.documentElement.scrollWidth - document.documentElement.clientWidth;
  expect(await page.evaluate(extra), page.url()).toBe(0);
}
