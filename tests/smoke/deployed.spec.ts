import { expect, test } from "@playwright/test";

const commit = process.env.SMOKE_COMMIT;

test("the deployed copy is healthy and is this commit", async ({ request }) => {
  test.setTimeout(330_000);
  // The old version answers until the new one passes its health check.
  await expect
    .poll(
      async () => (await (await request.get("/api/health")).json().catch(() => null))?.version,
      {
        timeout: 300_000,
        intervals: [5_000],
      },
    )
    .toBe(commit);
});

test("sign-in leads to Meta's page and back to this address", async ({
  page,
  request,
  baseURL,
}) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Continue with Instagram" })).toBeVisible();

  const response = await request.get("/api/auth/instagram", { maxRedirects: 0 });
  const target = new URL(response.headers().location!);
  expect(target.origin).toBe("https://www.facebook.com");
  expect(target.searchParams.get("redirect_uri")).toBe(
    new URL("/api/auth/instagram/callback", baseURL).toString(),
  );
});
