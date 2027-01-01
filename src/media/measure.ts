import { z } from "zod";
import { UserError } from "@/server/errors";
import { logError } from "@/server/log";
import { isStopping, run, upload } from "./run";

const probe = z.object({
  streams: z.array(
    z.object({
      codec_type: z.string().optional(),
      width: z.number().optional(),
      height: z.number().optional(),
      color_transfer: z.string().optional(),
      disposition: z.object({ attached_pic: z.number().optional() }).optional(),
      side_data_list: z.array(z.object({ rotation: z.number().optional() })).optional(),
    }),
  ),
  format: z.object({ duration: z.coerce.number().optional() }),
});

const MAX_MINUTES = 5;
const MAX_PIXELS = 4096 * 2304;

export type Measured = {
  /** As a viewer sees it, after the phone's rotation is applied. */
  width: number;
  height: number;
  seconds: number;
  hasSound: boolean;
  /** In LUFS. Null when there is no sound at all. */
  loudness: number | null;
  /** The brightness curve, when the clip is HDR. */
  hdr: "smpte2084" | "arib-std-b67" | null;
};

export async function measure(file: string): Promise<Measured> {
  let info;
  try {
    const { stdout } = await run("ffprobe", [
      ...["-v", "error", "-show_streams", "-show_format", "-of", "json", ...upload(file)],
    ]);
    info = probe.parse(JSON.parse(stdout));
  } catch (error) {
    if (isStopping()) throw error;
    logError("Unreadable clip", error);
    throw new UserError(
      "This file couldn't be read as a video. Try filming or exporting it again.",
    );
  }
  const video = info.streams.find(
    (stream) => stream.codec_type === "video" && !stream.disposition?.attached_pic,
  );
  if (!video?.width || !video.height) throw new UserError("There is no video in this file.");
  const seconds = info.format.duration;
  if (!seconds)
    throw new UserError("This file doesn't say how long it is. Export it as an MP4 and try again.");
  // Before anything reads the whole file, so an extreme one can't hold up or crash the worker.
  if (seconds > MAX_MINUTES * 60)
    throw new UserError(`A take can be up to ${MAX_MINUTES} minutes long.`);
  if (video.width * video.height > MAX_PIXELS)
    throw new UserError("The picture is too large. Film in 4K or lower.");

  const rotation = video.side_data_list?.find((data) => data.rotation)?.rotation ?? 0;
  const turned = Math.abs(Math.round(rotation / 90)) % 2 === 1;
  const hasSound = info.streams.some((stream) => stream.codec_type === "audio");
  const curve = video.color_transfer;
  return {
    width: turned ? video.height : video.width,
    height: turned ? video.width : video.height,
    seconds,
    hasSound,
    loudness: hasSound ? await loudness(file) : null,
    hdr: curve === "smpte2084" || curve === "arib-std-b67" ? curve : null,
  };
}

/** In LUFS, or null for silence. */
export async function loudness(file: string): Promise<number | null> {
  const { stderr } = await run("ffmpeg", [
    ...["-nostats", ...upload(file), "-map", "0:a:0", "-af", "ebur128", "-f", "null", "-"],
  ]);
  const found = [...stderr.matchAll(/I:\s+(-?[\d.]+|-inf) LUFS/g)].at(-1)?.[1];
  // -70 is the lowest the measurement goes, which is what silence gets.
  return found === undefined || found === "-inf" || Number(found) <= -70 ? null : Number(found);
}
