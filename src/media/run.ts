import { spawn, type ChildProcess } from "node:child_process";

const TIMEOUT_MS = 10 * 60 * 1000;
const KEEP = 1_000_000;

/**
 * Opens an uploaded file only as an ordinary video. Without this, a playlist posing as a video
 * could make ffmpeg open other files or addresses.
 */
export const upload = (file: string) => [
  ...["-protocol_whitelist", "file"],
  ...["-format_whitelist", "mov,mp4,m4a,3gp,3g2,mj2,matroska,webm"],
  ...["-i", file],
];

const running = new Set<ChildProcess>();
let stopping = false;

/** Ends every program for good, because the worker is about to stop. Whatever ran fails. */
export function stopPrograms() {
  stopping = true;
  for (const child of running) child.kill("SIGKILL");
}

/** Whether work failed only because the worker is stopping, which says nothing about the video. */
export const isStopping = () => stopping;

/** Runs ffmpeg, ffprobe or a script. None is given the app's settings, which hold secrets. */
export function run(command: "ffmpeg" | "ffprobe" | "node", args: string[]) {
  return new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
    if (stopping)
      return reject(new Error(`${command} didn't start, because the worker is stopping`));
    const [program, options] =
      command === "node" ? [process.execPath, args] : [command, ["-hide_banner", ...args]];
    const child = spawn(program, options, {
      env: { PATH: process.env.PATH, NODE_ENV: process.env.NODE_ENV },
      stdio: ["ignore", "pipe", "pipe"],
      timeout: TIMEOUT_MS,
      killSignal: "SIGKILL",
      // Out of the terminal's group, so Ctrl-C reaches only the worker, which then stops this itself.
      detached: true,
    });
    running.add(child);
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (text) => (stdout = (stdout + text).slice(-KEEP)));
    child.stderr.setEncoding("utf8").on("data", (text) => (stderr = (stderr + text).slice(-KEEP)));
    child.on("error", (error) => {
      running.delete(child);
      reject(error);
    });
    child.on("close", (code, signal) => {
      running.delete(child);
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(`${command} stopped (${signal ?? code}): ${stderr.slice(-500)}`));
    });
  });
}
