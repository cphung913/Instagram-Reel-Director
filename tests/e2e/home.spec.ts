import { expect, test, type Page } from "@playwright/test";
import { expectAccessible, signInWithProfile, startReel } from "./support";

test("the home page loads and is accessible", { tag: "@home" }, async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Reel Director" })).toBeVisible();
  await expectAccessible(page);
});

test("the health check answers", { tag: "@home" }, async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.ok()).toBe(true);
  expect(await response.json()).toMatchObject({
    status: "ok",
    version: expect.stringMatching(/./),
  });
});

test(
  "pages can't be framed by other sites and don't name the server",
  { tag: "@home" },
  async ({ request }) => {
    const headers = (await request.get("/")).headers();
    expect(headers).toMatchObject({
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY",
      "referrer-policy": "same-origin",
    });
    expect(headers["x-powered-by"]).toBeUndefined();
  },
);

test("the menu shows where you are, also inside a reel", { tag: "@home" }, async ({ page }) => {
  await startReel(page);
  const menu = page.getByRole("navigation", { name: "Main" });
  await expect(menu.getByRole("link", { name: "Reels" })).toHaveAttribute("aria-current", "true");
  await menu.getByRole("link", { name: "Ideas" }).click();
  await expect(menu.getByRole("link", { name: "Ideas" })).toHaveAttribute("aria-current", "page");
  await expect(menu.locator("[aria-current]")).toHaveCount(1);
});

test(
  "every screen fits and is accessible in dark mode",
  { tag: ["@home", "@sign-in", "@profile", "@ideas", "@scripts", "@film", "@finish"] },
  async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/");
    await expectFits(page);
    await page.goto("/signed-in");
    await expectFits(page);
    await startReel(page);
    const reel = page.url().replace(/\/film$/, "");
    await page.goto("/ideas");
    await page.getByRole("button", { name: "Show five" }).click();
    await expect(page.getByRole("button", { name: "Reject" })).toHaveCount(5);
    for (const path of ["/profile", "/ideas", "/reels", reel, `${reel}/film`, `${reel}/finish`]) {
      await page.goto(path);
      await expectFits(page);
    }
  },
);

test("a long title keeps its beginning on its cover", { tag: "@scripts" }, async ({ page }) => {
  await startReel(
    page,
    "Everything I would tell someone new about filming at home ".repeat(3).trim(),
  );
  await page.goto("/reels");
  const title = page.getByRole("main").getByRole("link", { name: "Everything I would" });
  const [top, tileTop] = await title.evaluate((link) => [
    link.getBoundingClientRect().top,
    link.closest("li")!.getBoundingClientRect().top,
  ]);
  expect(top).toBeGreaterThan(tileTop);
});

test("a long saved idea leaves its button on one line", { tag: "@ideas" }, async ({ page }) => {
  await signInWithProfile(page);
  await page.getByLabel("What's the reel about?").fill("What I would tell someone new ".repeat(4));
  await page.getByRole("button", { name: "Save idea" }).click();
  const saved = page.getByRole("region", { name: "Saved ideas" });
  const button = saved.getByRole("button", { name: "Film this" });
  await expect(button).toBeVisible();
  expect((await button.boundingBox())!.height).toBeLessThan(60);
  await expectFits(page);
});

async function expectFits(page: Page) {
  await expectAccessible(page);
  const extra = () => document.documentElement.scrollWidth - document.documentElement.clientWidth;
  expect(await page.evaluate(extra), page.url()).toBe(0);
}
