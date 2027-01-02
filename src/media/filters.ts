import { run } from "./run";

/** Some builds of ffmpeg, such as Homebrew's plain one, leave out filters that the app needs. */
async function hasFilter(name: string) {
  const { stdout } = await run("ffmpeg", ["-filters"]);
  return stdout.split("\n").some((line) => line.trim().split(/\s+/)[1] === name);
}

export const canConvertHdr = () => hasFilter("zscale");
export const canDrawCaptions = () => hasFilter("ass");
