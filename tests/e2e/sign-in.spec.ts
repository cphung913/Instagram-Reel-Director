import { expect, test, type Page } from "@playwright/test";
import { answerFromMeta, signIn } from "./support";

test("sign in with Instagram, then sign out", { tag: "@sign-in" }, async ({ page, isMobile }) => {
  await page.goto("/");
  // Stands in for Meta's own page, which sends people back once they have signed in.
  await page.context().route(/\/api\/auth\/instagram(\?popup)?$/, async (route) => {
    const response = await route.fetch({ maxRedirects: 0 });
    const next = answerFromMeta(response.headers().location!).replaceAll("&", "&amp;");
    const body = `<title>Meta</title><meta http-equiv="refresh" content="0;url=${next}">`;
    await route.fulfill({ contentType: "text/html", body });
  });
  const windows: Page[] = [];
  page.on("popup", (popup) => windows.push(popup));
  await page.getByRole("link", { name: "Continue with Instagram" }).click();
  await expect(page.getByText("@demo.creator")).toBeVisible();

  // A phone stays in the same tab. Elsewhere a pop-up opens, and closes itself when done.
  expect(windows).toHaveLength(isMobile ? 0 : 1);
  await expect.poll(() => windows.every((popup) => popup.isClosed())).toBe(true);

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

test(
  "cancelling at Meta is explained on the page where it started",
  { tag: "@sign-in" },
  async ({ page }) => {
    await page.goto("/");
    // Meta's sign-in, as it answers when someone presses Cancel.
    await page.context().route(/\/api\/auth\/instagram(\?popup)?$/, async (route) => {
      // Fetched for its cookie. A page that moves on, because Safari's engine can't fake a redirect.
      await route.fetch({ maxRedirects: 0 });
      const next = "/api/auth/instagram/callback?error=access_denied";
      const body = `<meta http-equiv="refresh" content="0;url=${next}">`;
      await route.fulfill({ contentType: "text/html", body });
    });
    await page.getByRole("link", { name: "Continue with Instagram" }).click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText("cancelled");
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

test("a sign-in that Meta refuses says what to fix", { tag: "@sign-in" }, async ({ page }) => {
  const alert = page.getByRole("main").getByRole("alert");
  for (const [code, says] of [
    ["wrong-secret", "META_APP_SECRET"],
    ["wrong-address", "/api/auth/instagram/callback as the redirect URL"],
    ["too-often", "wait an hour"],
    ["strange", "we don't know why"],
  ] as const) {
    const start = await page.request.get("/api/auth/instagram", { maxRedirects: 0 });
    await page.goto(answerFromMeta(start.headers().location!, code));
    await expect(alert).toContainText(says);
  }
  await page.goto("/api/auth/instagram/callback?error=server_error&error_description=Oops");
  await expect(alert).toContainText("Meta stopped the sign-in");
});
