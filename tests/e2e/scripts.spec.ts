import { expect, test } from "@playwright/test";
import { editScript, expectAccessible, startReel } from "./support";

test(
  "a script can be edited, rewritten, reordered and cut",
  { tag: "@scripts" },
  async ({ page }) => {
    await startReel(page);
    await editScript(page);
    const parts = page.getByRole("main").locator("ol > li");
    await expect(parts).toHaveCount(3);
    await expect(page.getByText("3 parts, about 13 seconds")).toBeVisible();
    await expectAccessible(page);

    await parts.nth(1).getByLabel("Say").fill("I work in blocks now.");
    await parts.nth(1).getByRole("button", { name: "Save part 2" }).click();
    await expect(parts.nth(1).getByText("Saved.")).toBeVisible();

    await parts.nth(2).getByLabel("Film").fill("Typed but not saved");
    await page.getByRole("button", { name: "Move part 2 up" }).click();
    await expect(parts.first().getByLabel("Say")).toHaveValue("I work in blocks now.");
    await expect(parts.nth(2).getByLabel("Film")).toHaveValue("Typed but not saved");

    await parts.first().getByText("Rewrite part 1").click();
    await parts.first().getByLabel("What should change?").fill("add a joke");
    await parts.first().getByRole("button", { name: "Rewrite", exact: true }).click();
    await expect(parts.first().getByLabel("Say")).toHaveValue("Rewritten: add a joke");

    await parts.nth(1).getByText("Delete part 2").click();
    await parts.nth(1).getByRole("button", { name: "Delete part" }).click();
    await expect(parts).toHaveCount(2);
    await page.reload();
    await expect(parts).toHaveCount(2);
    await expect(parts.first().getByLabel("Say")).toHaveValue("Rewritten: add a joke");
  },
);

test("saving never flashes the old text", { tag: "@scripts" }, async ({ page }) => {
  await startReel(page);
  await editScript(page);
  const say = page.getByLabel("Say").first();
  const save = page.getByRole("button", { name: "Save part 1" });
  // Several times, because it depends on what the browser gets to first.
  for (const text of ["One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight"]) {
    await say.fill(text);
    const shown = say.evaluate(async (field: HTMLTextAreaElement) => {
      const seen = new Set<string>();
      for (let frame = 0; frame < 40; frame++) {
        seen.add(field.value);
        await new Promise(requestAnimationFrame);
      }
      return [...seen];
    });
    await save.click();
    expect(await shown).toEqual([text]);
    await expect(save).toBeEnabled();
  }
});

test(
  "unfinished reels wait on the home screen until deleted",
  { tag: ["@scripts", "@home"] },
  async ({ page }) => {
    await startReel(page, "My morning reset");
    await page.goto("/");
    await expect(page).toHaveURL(/\/reels$/);
    await expectAccessible(page);
    await page.getByRole("link", { name: "My morning reset" }).click();
    await editScript(page);
    const script = page.url();
    await page.getByText("Delete this reel").click();
    await page.getByRole("button", { name: "Delete reel" }).click();
    await expect(page.getByText("Nothing in progress")).toBeVisible();

    // An old link or tab says so and leads back.
    for (const address of [script, `${script}/film`, `${script}/finish`]) {
      expect((await page.goto(address))!.status()).toBe(404);
      await expect(page.getByRole("heading", { name: "This reel isn't here" })).toBeVisible();
    }
    await expectAccessible(page);
    await page.getByRole("link", { name: "Go to your reels" }).click();
    await expect(page).toHaveURL(/\/reels$/);
  },
);

test("a reel that isn't yours is not found", { tag: "@scripts" }, async ({ page, browser }) => {
  await startReel(page);
  const other = await (await browser.newContext()).newPage();
  await startReel(other, "Someone else's reel");
  const response = await page.goto(new URL(other.url()).pathname);
  expect(response!.status()).toBe(404);
});

test("a failed rewrite keeps the edit and the request", { tag: "@scripts" }, async ({ page }) => {
  await startReel(page);
  await editScript(page);
  const part = page.getByRole("main").locator("ol > li").first();
  await part.getByLabel("Say").fill("My edit");
  await part.getByText("Rewrite part 1").click();
  await part.getByLabel("What should change?").fill("fail");
  await part.getByRole("button", { name: "Rewrite", exact: true }).click();
  await expect(part.getByRole("alert")).toContainText("Gemini didn't answer");
  await expect(part.getByLabel("What should change?")).toHaveValue("fail");
  await expect(part.getByLabel("Say")).toHaveValue("My edit");
  await part.getByLabel("What should change?").fill("try again");
  await part.getByRole("button", { name: "Rewrite", exact: true }).click();
  await expect(part.getByLabel("Say")).toHaveValue("Rewritten: try again");
});

test(
  "an old tab keeps its typing and learns about the newer version",
  { tag: "@scripts" },
  async ({ page }) => {
    await startReel(page);
    await editScript(page);
    const old = await page.context().newPage();
    await old.goto(page.url());
    await page.getByLabel("Say").first().fill("From the first tab");
    await page.getByRole("button", { name: "Save part 1" }).click();
    await expect(page.getByText("Saved.")).toBeVisible();

    await old.getByLabel("Film").first().fill("Garden");
    await old.getByRole("button", { name: "Save part 1" }).click();
    await expect(old.getByText("changed somewhere else")).toBeVisible();
    await expect(old.getByLabel("Say").first()).toHaveValue("From the first tab");
    await expect(old.getByLabel("Film").first()).toHaveValue("Garden");
    await old.getByRole("button", { name: "Save part 1" }).click();
    await expect(old.getByText("Saved.")).toBeVisible();
  },
);

test(
  "typing in an old tab can't replace a newer edit unnoticed",
  { tag: "@scripts" },
  async ({ page }) => {
    await startReel(page);
    await editScript(page);
    const old = await page.context().newPage();
    await old.goto(page.url());
    const part = old.getByRole("main").locator("ol > li").first();
    await part.getByLabel("Say").fill("From the old tab");
    await page.getByLabel("Say").first().fill("From the new tab");
    await page.getByRole("button", { name: "Save part 1" }).click();
    await expect(page.getByText("Saved.")).toBeVisible();

    // Saving something else refreshes the old tab, but not what is being typed there.
    await old.getByLabel("Film").nth(1).fill("Garden");
    await old.getByRole("button", { name: "Save part 2" }).click();
    await expect(old.getByText("Saved.")).toBeVisible();
    await part.getByRole("button", { name: "Save part 1" }).click();
    await expect(part.getByText("changed somewhere else")).toBeVisible();
    await expect(part.getByLabel("Say")).toHaveValue("From the old tab");
    await page.reload();
    await expect(page.getByLabel("Say").first()).toHaveValue("From the new tab");
    await part.getByRole("button", { name: "Save part 1" }).click();
    await expect(part.getByText("Saved.")).toBeVisible();
  },
);

test(
  "a rewrite that fails can't replace what another tab saved meanwhile",
  { tag: "@scripts" },
  async ({ page }) => {
    await startReel(page);
    await editScript(page);
    const part = page.getByRole("main").locator("ol > li").first();
    await part.getByLabel("Say").fill("From the first tab");
    await part.getByText("Rewrite part 1").click();
    await part.getByLabel("What should change?").fill("slow fail");
    await part.getByRole("button", { name: "Rewrite", exact: true }).click();

    const other = await page.context().newPage();
    await expect(async () => {
      await other.goto(page.url());
      await expect(other.getByLabel("Say").first()).toHaveValue("From the first tab", {
        timeout: 1,
      });
    }).toPass();
    await other.getByLabel("Say").first().fill("From the second tab");
    await other.getByRole("button", { name: "Save part 1" }).click();
    await expect(other.getByText("Saved.")).toBeVisible();

    // The app asks a second time before it gives up, and each try here is slow.
    await expect(part.getByRole("alert")).toContainText("Gemini didn't answer", {
      timeout: 15_000,
    });
    await part.getByRole("button", { name: "Save part 1" }).click();
    await expect(part.getByRole("alert")).toContainText("changed somewhere else");
    await other.reload();
    await expect(other.getByLabel("Say").first()).toHaveValue("From the second tab");
  },
);

test("a part can be added, and a rewrite undone", { tag: "@scripts" }, async ({ page }) => {
  await startReel(page);
  await editScript(page);
  const parts = page.getByRole("main").locator("ol > li");
  await page.getByText("Add a part").click();
  const adding = page.getByRole("group", { name: "New part" });
  await adding.getByLabel("Say").fill("Tell me your version.");
  await adding.getByRole("button", { name: "Add part" }).click();
  await expect(parts).toHaveCount(4);
  await expect(parts.nth(3).getByLabel("Say")).toHaveValue("Tell me your version.");
  await expect(adding.getByLabel("Say")).toHaveValue("");
  await expectAccessible(page);

  // Typed but not added. Leaving adds it, like any other typing.
  await adding.getByLabel("Say").fill("One more thing.");
  await page.getByRole("link", { name: "Go to filming" }).click();
  await expect(page.getByText("0 of 5 parts")).toBeVisible();
  await expect(page.getByText("One more thing.")).toBeVisible();
  await editScript(page);
  await expect(parts).toHaveCount(5);

  const last = parts.nth(3);
  await expect(last.getByRole("button", { name: "Undo rewrite" })).toBeHidden();
  await last.getByText("Rewrite part 4").click();
  await last.getByRole("button", { name: "Rewrite", exact: true }).click();
  await expect(last.getByLabel("Say")).toHaveValue("Rewritten: simpler");
  await last.getByRole("button", { name: "Undo rewrite" }).click();
  await expect(last.getByLabel("Say")).toHaveValue("Tell me your version.");
  await expect(last.getByRole("button", { name: "Undo rewrite" })).toBeHidden();
});

test(
  "undoing a rewrite never throws away what was typed since",
  { tag: "@scripts" },
  async ({ page }) => {
    await startReel(page);
    await editScript(page);
    const part = page.getByRole("main").locator("ol > li").first();
    await part.getByText("Rewrite part 1").click();
    await part.getByRole("button", { name: "Rewrite", exact: true }).click();
    await expect(part.getByLabel("Say")).toHaveValue("Rewritten: simpler");
    await part.getByLabel("Film").fill("Garden");
    await part.getByRole("button", { name: "Undo rewrite" }).click();
    await expect(part.getByRole("alert")).toContainText("Save what you typed");
    await expect(part.getByLabel("Film")).toHaveValue("Garden");
    await part.getByRole("button", { name: "Drop what I typed" }).click();
    await part.getByRole("button", { name: "Undo rewrite" }).click();
    await expect(part.getByLabel("Say")).toHaveValue("Why I stopped using timers");
  },
);

test("a part whose answer got lost is not added twice", { tag: "@scripts" }, async ({ page }) => {
  await startReel(page);
  await editScript(page);
  const parts = page.getByRole("main").locator("ol > li");
  const adding = page.getByRole("group", { name: "New part" });
  await page.getByText("Add a part").click();
  await adding.getByLabel("Say").fill("Only once.");
  // The server gets the request, but its answer never arrives.
  await page.route("**/reels/*", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    await route.fetch();
    await route.abort();
  });
  await adding.getByRole("button", { name: "Add part" }).click();
  await expect(page.getByText("The connection dropped")).toBeVisible();
  await page.unroute("**/reels/*");
  await page.reload();
  await expect(parts).toHaveCount(4);

  await page.getByText("Add a part").click();
  await adding.getByLabel("Say").fill("Changed since.");
  await adding.getByRole("button", { name: "Add part" }).click();
  await expect(page.getByText("already added")).toBeVisible();
  await page.getByRole("link", { name: "Go to filming" }).click();
  await expect(page.getByText("Tap again to leave")).toBeVisible();
  await page.getByRole("button", { name: "Drop what I typed" }).click();
  await expect(parts).toHaveCount(4);

  await adding.getByLabel("Say").fill("A new one.");
  await adding.getByRole("button", { name: "Add part" }).click();
  await expect(parts).toHaveCount(5);
});

test(
  "a gap left in the script is pointed out before filming, until it is filled in",
  { tag: ["@film", "@scripts"] },
  async ({ page }) => {
    await startReel(page);
    await expect(page.getByText("Fill in")).toBeHidden();
    await editScript(page);
    const part = page.getByRole("main").locator("ol > li").nth(1);
    await part.getByLabel("Say").fill("I saved [number] hours.");
    await page.getByRole("link", { name: "Go to filming" }).click();
    await expect(part.getByText("Fill in [number] before you film this part.")).toBeVisible();
    await expectAccessible(page);

    await part.getByRole("link", { name: "Fill it in" }).click();
    await expect(page).toHaveURL(/#part-/);
    await expect(part.getByText("Fill in [number] before you film this part.")).toBeVisible();
    await part.getByLabel("Say").fill("I saved six hours.");
    await part.getByRole("button", { name: "Save part 2" }).click();
    await expect(part.getByText("Fill in")).toBeHidden();
  },
);
