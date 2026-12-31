import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Browser } from "@playwright/test";
import { run } from "@/media/run";

/** A drawn person talking to camera, because no real footage goes in this repository. */
const scene = (wall: string, light: string, shirt: string, sideways: boolean) => `
<body style="margin:0;background:${wall}">
  <svg viewBox="${sideways ? "-292 0 853 480" : "0 0 270 480"}" style="display:block;width:100vw">
    <circle cx="205" cy="120" r="92" fill="${light}" opacity=".6" />
    <path fill="${shirt}" d="M0 480V410c18-62 64-84 135-84s117 22 135 84v70Z" />
    <path fill="#c9735a" d="M108 270h54v62c-14 20-40 20-54 0Z" />
    <path fill="#2b0d45" d="M72 210c-8-66 24-98 66-98s72 30 62 96c-2 30-6 48-14 62H86c-8-16-12-34-14-60Z" />
    <path fill="#f0a07f" d="M90 196c26 0 52-10 66-30 6 16 14 24 26 30-2 56-20 90-46 90s-44-34-46-90Z" />
    <path fill="none" stroke="#2b0d45" stroke-width="5" stroke-linecap="round" d="M108 214h12M150 214h12" />
    <path fill="#fff" d="M118 244h34c-3 14-10 19-17 19s-14-5-17-19Z" />
    <text x="135" y="40" text-anchor="middle" font="600 13px sans-serif" font-family="sans-serif"
      font-size="13" font-weight="700" letter-spacing="2" fill="#fff" opacity=".85">DEMO CLIP</text>
  </svg>
</body>`;

export async function drawClip(
  browser: Browser,
  look: { wall: string; light: string; shirt: string },
  { seconds, sideways = false }: { seconds: number; sideways?: boolean },
): Promise<string> {
  const [width, height] = sideways ? [1920, 1080] : [1080, 1920];
  const folder = await mkdtemp(path.join(tmpdir(), "reel-scene-"));
  const picture = path.join(folder, "scene.png");
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  await page.setContent(scene(look.wall, look.light, look.shirt, sideways));
  await page.screenshot({ path: picture });
  await page.close();

  const clip = path.join(folder, "clip.mp4");
  await run("ffmpeg", [
    ...["-loop", "1", "-framerate", "30", "-i", picture, "-f", "lavfi", "-i", "sine=frequency=300"],
    ...["-t", String(seconds), "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p"],
    clip,
  ]);
  return clip;
}
