import { spawn } from "node:child_process";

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

/** Runs ffmpeg or ffprobe. Neither is given the app's settings, which hold secrets. */
export function run(command: "ffmpeg" | "ffprobe", args: string[]) {
  return new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
    const child = spawn(command, ["-hide_banner", ...args], {
      env: { PATH: process.env.PATH, NODE_ENV: process.env.NODE_ENV },
      stdio: ["ignore", "pipe", "pipe"],
      timeout: TIMEOUT_MS,
      killSignal: "SIGKILL",
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (text) => (stdout = (stdout + text).slice(-KEEP)));
    child.stderr.setEncoding("utf8").on("data", (text) => (stderr = (stderr + text).slice(-KEEP)));
    child.on("error", reject);
    child.on("close", (code, signal) =>
      code === 0
        ? resolve({ stdout, stderr })
        : reject(new Error(`${command} stopped (${signal ?? code}): ${stderr.slice(-500)}`)),
    );
  });
}
