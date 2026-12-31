import { expect, test } from "@playwright/test";
import { signIn } from "./support";

test("sign in with Instagram, then sign out", { tag: "@sign-in" }, async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Continue with Instagram" }).click();
  await expect(page.getByText("@demo.creator")).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("link", { name: "Continue with Instagram" })).toBeVisible();
  await page.goto("/profile");
  await expect(page.getByText("@demo.creator")).toBeHidden();
});

test("a sign-in that didn't start here is refused", { tag: "@sign-in" }, async ({ page }) => {
  await page.goto("/api/auth/instagram/callback?code=stolen&state=made-up");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("expired");
  await expect(page.getByText("@demo.creator")).toBeHidden();
});

test(
  "an answer that doesn't match the sign-in started here is refused",
  { tag: "@sign-in" },
  async ({ page }) => {
    await page.request.get("/api/auth/instagram", { maxRedirects: 0 });
    await page.goto("/api/auth/instagram/callback?code=stolen&state=made-up");
    await expect(page.getByRole("main").getByRole("alert")).toContainText("expired");
    await expect(page.getByText("@demo.creator")).toBeHidden();
  },
);

test(
  "someone who isn't allowed is told their account ID",
  { tag: "@sign-in" },
  async ({ page }) => {
    await page.goto("/?problem=private&account=17841400000000001");
    await expect(page.getByRole("main").getByRole("alert")).toContainText("17841400000000001");
    await page.goto("/?problem=private&account=<b>1</b>");
    await expect(page.getByRole("main").getByRole("alert")).not.toContainText("account ID");
  },
);

test("a sign-in answer works only once", { tag: "@sign-in" }, async ({ page }) => {
  const callback = await signIn(page);
  await expect(page.getByText("@demo.creator")).toBeVisible();
  const replay = await page.request.get(callback, { maxRedirects: 0 });
  expect(replay.headers().location).toContain("problem=expired");
});

test("cancelling on Instagram says so", { tag: "@sign-in" }, async ({ page }) => {
  await page.goto("/api/auth/instagram/callback?error=access_denied");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("cancelled");
});
