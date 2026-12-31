import { expect, test } from "@playwright/test";
import { expectAccessible } from "./support";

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
