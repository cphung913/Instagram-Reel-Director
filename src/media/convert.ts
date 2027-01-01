import { UserError } from "@/server/errors";
import { canConvertHdr } from "./filters";
import type { Measured } from "./measure";
import { run, upload } from "./run";

const WIDTH = 1080;
const HEIGHT = 1920;

/** The format of every converted clip and of the finished reel. */
export const VIDEO = [
  ...["-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-profile:v", "high"],
  ...["-pix_fmt", "yuv420p", "-r", "30", "-g", "60", "-video_track_timescale", "30000"],
];
export const AUDIO = ["-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2"];
export const MP4 = [
  // Leaves out names and locations the phone stored in the original.
  ...["-map_metadata", "-1", "-map_chapters", "-1", "-movflags", "+faststart", "-f", "mp4"],
];

/** Newer versions of ffmpeg label a file with what the picture says, not with options. */
export const COLOUR = "setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709";

/** Makes an upright 1080 by 1920 copy at 30 frames a second in standard colour. */
export async function convert(input: string, output: string, clip: Measured) {
  if (clip.hdr && !(await canConvertHdr()))
    throw new UserError(
      "This take is in HDR, which the worker's ffmpeg can't convert. Install ffmpeg-full as the README says and restart the worker, then check the take again. Or turn off HDR video in your phone's camera settings and film it again.",
    );
  // ffmpeg applies the phone's rotation itself before these filters.
  const fill = `scale=${WIDTH}:${HEIGHT}:force_original_aspect_ratio=increase`;
  const colour = clip.hdr
    ? [
        `zscale=tin=${clip.hdr}:min=bt2020nc:pin=bt2020:t=linear:npl=100`,
        "format=gbrpf32le,zscale=p=bt709,tonemap=hable:desat=0",
        "zscale=t=bt709:m=bt709:r=tv",
      ]
    : [];
  const video = [
    clip.hdr ? fill : `${fill}:out_color_matrix=bt709:out_range=tv`,
    `crop=${WIDTH}:${HEIGHT}`,
    "fps=30",
    ...colour,
    `format=yuv420p,setsar=1,${COLOUR}`,
  ].join(",");
  await run("ffmpeg", [
    ...["-y", "-nostats", "-loglevel", "error", ...upload(input)],
    ...(clip.hasSound ? [] : ["-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo"]),
    ...["-map", "0:V:0", "-map", clip.hasSound ? "0:a:0" : "1:a:0"],
    ...["-vf", video, "-af", "aresample=48000:async=1:first_pts=0,apad"],
    ...["-t", String(clip.seconds), ...VIDEO, ...AUDIO, ...MP4, output],
  ]);
}
