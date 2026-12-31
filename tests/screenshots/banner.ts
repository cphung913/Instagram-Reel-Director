import { readFile } from "node:fs/promises";
import type { Browser } from "@playwright/test";

const inline = async (file: string, type: string) =>
  `data:${type};base64,${(await readFile(file)).toString("base64")}`;

/** The picture at the top of the README. 1280 by 640 is also what GitHub asks for in link previews. */
export async function drawBanner(browser: Browser, screens: string[], output: string) {
  const font = await inline(
    "node_modules/@fontsource-variable/figtree/files/figtree-latin-wght-normal.woff2",
    "font/woff2",
  );
  const mark = await inline("src/app/icon.svg", "image/svg+xml");
  const phones = await Promise.all(screens.map((file) => inline(file, "image/png")));
  const page = await browser.newPage({
    viewport: { width: 1280, height: 640 },
    deviceScaleFactor: 2,
  });
  await page.setContent(`
    <style>
      @font-face { font-family: Figtree; src: url(${font}); font-weight: 300 900; }
      html { overflow: hidden; background: #0d0a14; }
      body { margin: 0; width: 1280px; height: 640px; overflow: hidden; position: relative; color: #fff;
        font-family: Figtree; background:
          radial-gradient(900px 620px at 88% 10%, #7c2ae8cc, transparent 70%),
          radial-gradient(800px 600px at 62% 105%, #e0256fcc, transparent 70%),
          radial-gradient(500px 400px at 0% 0%, #ff7a3d44, transparent 70%), #0d0a14; }
      .words { position: absolute; left: 72px; top: 0; bottom: 0; width: 470px;
        display: flex; flex-direction: column; justify-content: center; }
      .mark { width: 76px; }
      h1 { margin: 22px 0 14px; font-size: 76px; line-height: 1; letter-spacing: -.04em; font-weight: 800; }
      p { margin: 0; font-size: 27px; line-height: 1.35; color: #ffffffd9; }
      .phone { position: absolute; width: 246px; border-radius: 34px; border: 7px solid #17131f;
        outline: 1px solid #ffffff40; box-shadow: 0 30px 70px #000a; }
      .a { left: 588px; top: 118px; transform: rotate(-7deg); }
      .b { left: 985px; top: 118px; transform: rotate(7deg); }
      .c { left: 780px; top: 60px; width: 262px; }
    </style>
    <div class="words"><img class="mark" src="${mark}"><h1>Reel Director</h1>
      <p>From a reel idea to a finished vertical video, one take at a time.</p></div>
    <img class="phone a" src="${phones[0]}"><img class="phone b" src="${phones[1]}">
    <img class="phone c" src="${phones[2]}">`);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: output });
  await page.close();
}
