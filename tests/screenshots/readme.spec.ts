import path from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { and, eq } from "drizzle-orm";
import { connect } from "@/db/client";
import { ideas, parts } from "@/db/schema";
import { run } from "@/media/run";
import { env } from "../../playwright.config";
import { signInWithProfile } from "../e2e/support";
import { drawBanner } from "./banner";
import { drawClip } from "./scene";

// Made-up examples, so the pictures show what the screens are for. The README says so too.
const examples = [
  ["I planned my week wrong for five years.", "Your planning reels are saved most."],
  ["Your desk is why you can't focus.", "Desk habits did best of your recent reels."],
  ["Three tabs. That's the whole system.", "Short, practical, and opens with a claim."],
  ["Stop filming at your desk.", "Follows on from your camera setup reel."],
  ["The two-minute reset I do at 3 pm.", "A habit people at home can copy today."],
] as const;

const script = [
  ["I used timers every day for a year. Then I quit.", "Talk to camera at your desk", 4],
  ["The bell kept going off right when I got into it.", "Hold up the timer, then put it away", 6],
  ["Now I stop when the thought is finished.", "Close the notebook and look up", 5],
] as const;

const looks = [
  {
    wall: "linear-gradient(160deg,#ff8a4c,#e0256f 60%,#7c2ae8)",
    light: "#ffc46b",
    shirt: "#4b1578",
  },
  {
    wall: "linear-gradient(160deg,#4cc9f0,#4361ee 60%,#3a0ca3)",
    light: "#bdf0ff",
    shirt: "#10104a",
  },
  {
    wall: "linear-gradient(160deg,#ffd166,#ef8354 60%,#c4137a)",
    light: "#fff1c2",
    shirt: "#5a1a3c",
  },
];

const png = (name: string) => test.info().outputPath(`${name}.png`);

const save = (name: string) =>
  run("ffmpeg", [
    ...["-y", "-loglevel", "error", "-i", png(name), "-c:v", "libwebp", "-quality", "88"],
    path.join("docs/images", `${name}.webp`),
  ]);

async function shoot(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready);
  // The browser draws a spinner over a video until its first picture has settled.
  for (const video of await page.locator("video").all())
    await expect(video).toHaveJSProperty("readyState", 4);
  await page.waitForTimeout(1000);
  await page.screenshot({ path: png(name), animations: "disabled" });
  await save(name);
}

/** Puts something at the top of the screen, just under the app's own bar. */
const scrollTo = (target: Locator) =>
  target.evaluate((element) => scrollBy(0, element.getBoundingClientRect().top - 84));

const { db, close } = connect(env.DATABASE_URL);
test.afterAll(close);

test("take the README's pictures", async ({ page, browser }) => {
  await signInWithProfile(page);
  await page.getByRole("button", { name: "Show five ideas" }).click();
  await expect(page.getByRole("button", { name: "Show five more" })).toBeVisible();
  const suggested = page.getByRole("region", { name: "New ideas" }).locator("[name=idea]");
  for (const [i, [hook, fit]] of examples.entries())
    await db
      .update(ideas)
      .set({ hook, fit })
      .where(eq(ideas.id, await suggested.nth(i).inputValue()));
  await page.reload();
  await shoot(page, "ideas");

  const own = page.getByRole("region", { name: "Your own idea" });
  await own.getByLabel("What's the reel about?").fill("Why I stopped using timers");
  await own.getByRole("button", { name: "Film this" }).click();
  await expect(page).toHaveURL(/\/film$/);
  const film = page.url();
  const reelId = film.split("/").at(-2)!;
  for (const [position, [words, shot, targetSeconds]] of script.entries())
    await db
      .update(parts)
      .set({ words, shot, targetSeconds, framing: "Head and shoulders" })
      .where(and(eq(parts.reelId, reelId), eq(parts.position, position)));

  await page.getByRole("link", { name: "Edit script" }).click();
  await expect(page.getByLabel("Say").first()).toHaveValue(script[0][0]);
  await shoot(page, "script");

  await page.goto(film);
  const cards = page.getByRole("main").locator("ol > li");
  const add = async (part: number, clip: string, label: string) => {
    const card = cards.nth(part);
    await card.getByLabel(label).setInputFiles(clip);
    await expect(card.getByLabel("Add another take")).toBeEnabled();
  };
  await add(0, await drawClip(browser, looks[0]!, { seconds: 4, sideways: true }), "Add a take");
  await expect(cards.first().getByText("Try again")).toBeVisible({ timeout: 30_000 });
  await scrollTo(cards.first());
  await shoot(page, "film");

  for (const [part, look] of looks.entries())
    await add(
      part,
      await drawClip(browser, look, { seconds: script[part]![2] }),
      part ? "Add a take" : "Add another take",
    );
  await page.getByRole("link", { name: "Finish the reel" }).click({ timeout: 60_000 });
  await page.getByRole("button", { name: "Build reel" }).click();
  await expect(page.locator("video")).toBeVisible({ timeout: 60_000 });
  await shoot(page, "finish");

  await drawBanner(browser, [png("ideas"), png("film"), png("finish")], png("banner"));
  await save("banner");
});
