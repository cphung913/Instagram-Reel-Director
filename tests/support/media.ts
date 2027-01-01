import { createReadStream, existsSync } from "node:fs";
import { chmod, mkdtemp, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { run } from "@/media/run";
import type { Job, Queue } from "@/server/queue";
import { localStorage } from "@/server/storage/local";

const folder = () => mkdtemp(path.join(tmpdir(), "reel-test-"));

export async function temporaryStorage() {
  const root = await folder();
  return {
    ...localStorage(root),
    root,
    async files() {
      const entries = await readdir(root, { recursive: true, withFileTypes: true });
      return entries.filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name));
    },
  };
}

export function recordingQueue(): Queue & { jobs: Job[] } {
  const jobs: Job[] = [];
  return { jobs, send: async (job) => void jobs.push(job) };
}

type ClipOptions = {
  size?: string;
  seconds?: number;
  rate?: number;
  /** ffmpeg's source for the sound, or null for a clip without any. */
  sound?: string | null;
  /** Sent to ffmpeg just before the output file. */
  extra?: string[];
  name?: string;
};

/** Makes a small test video. No real footage is kept in this repository. */
export async function makeClip({
  size = "360x640",
  seconds = 1,
  rate = 25,
  sound = "sine=frequency=300",
  extra = [],
  name = "clip.mp4",
}: ClipOptions = {}): Promise<string> {
  const file = path.join(await folder(), name);
  await run("ffmpeg", [
    ...["-f", "lavfi", "-i", `testsrc2=size=${size}:rate=${rate}`],
    ...(sound === null ? [] : ["-f", "lavfi", "-i", sound]),
    ...["-t", String(seconds), "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p"],
    ...[...extra, file],
  ]);
  return file;
}

export const read = (file: string) => createReadStream(file);

/** What a finished file really contains. */
export async function inspect(file: string) {
  const { stdout } = await run("ffprobe", [
    ...["-v", "error", "-show_streams", "-show_format", "-of", "json", file],
  ]);
  const { streams, format } = JSON.parse(stdout) as {
    streams: Record<string, string | number>[];
    format: { duration: string; tags?: Record<string, string> };
  };
  const video = streams.find((stream) => stream.codec_type === "video")!;
  const audio = streams.find((stream) => stream.codec_type === "audio")!;
  return { video, audio, seconds: Number(format.duration), tags: format.tags ?? {} };
}

/**
 * A folder for the PATH with an ffmpeg that runs `script`, except when it is asked for its filters.
 * `$REAL` is the real one.
 */
export async function otherFfmpeg(script: string, filters = 'exec "$REAL" "$@"') {
  const bin = await folder();
  const real = (process.env.PATH ?? "")
    .split(path.delimiter)
    .map((entry) => path.join(entry, "ffmpeg"))
    .find((file) => existsSync(file));
  const file = path.join(bin, "ffmpeg");
  await writeFile(
    file,
    `#!/bin/sh\nREAL='${real}'\ncase "$*" in *-filters*) ${filters};; esac\n${script}\n`,
  );
  await chmod(file, 0o755);
  return `${bin}${path.delimiter}${process.env.PATH}`;
}
