import { readdirSync, rmSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { logError } from "./log";

const NAME = /^reel-director-(\d+)-/;

/** Gives the work a temporary folder, and removes it with everything in it afterwards. */
export async function inWorkFolder<T>(work: (folder: string) => Promise<T>): Promise<T> {
  // The process is in the name, so that another one can tell whether the folder is still in use.
  const folder = await mkdtemp(path.join(tmpdir(), `reel-director-${process.pid}-`));
  try {
    return await work(folder);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

/**
 * Removes the folders of this process and of ones that are gone. A worker that is killed can't
 * remove its own, and they hold people's videos. Only for when nothing here uses one.
 */
export function clearWorkFolders() {
  for (const name of readdirSync(tmpdir())) {
    const pid = Number(NAME.exec(name)?.[1]);
    if (!pid || (pid !== process.pid && isRunning(pid))) continue;
    try {
      rmSync(path.join(tmpdir(), name), { recursive: true, force: true });
    } catch (error) {
      // Such as one that belongs to another user of this computer.
      logError("A temporary folder couldn't be removed", error);
    }
  }
}

function isRunning(pid: number) {
  try {
    return process.kill(pid, 0);
  } catch (error) {
    // Anything else, such as a process of another user, is there.
    return (error as NodeJS.ErrnoException).code !== "ESRCH";
  }
}
