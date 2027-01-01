import { run } from "./run";

/** Some builds of ffmpeg, such as Homebrew's plain one, leave out the filter that converts HDR. */
export async function canConvertHdr() {
  const { stdout } = await run("ffmpeg", ["-filters"]);
  return /\szscale\s/.test(stdout);
}
