import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";

/** Signs in through the real sign-in addresses, as a new person each time. */
export async function signIn(page: Page) {
  const start = await page.request.get("/api/auth/instagram", { maxRedirects: 0 });
  const callback = new URL(start.headers().location!);
  callback.searchParams.set("code", randomUUID());
  await page.goto(callback.toString());
  return callback.toString();
}
