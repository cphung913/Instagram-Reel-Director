import * as fs from "node:fs";
import { mkdtemp, mkdir, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { clearWorkFolders, inWorkFolder } from "@/server/work-folder";

vi.mock("node:fs", { spy: true });
afterEach(() => vi.unstubAllEnvs());

/** Higher than any system gives out, so no process has it. */
const GONE = 2 ** 30;

async function temporary(...names: string[]) {
  const folder = await mkdtemp(path.join(tmpdir(), "reel-test-"));
  for (const name of names) await mkdir(path.join(folder, name));
  vi.stubEnv("TMPDIR", folder);
  return folder;
}

test("only folders that no other running worker uses are cleared", async () => {
  const other = `reel-director-${process.ppid}-a`;
  const folder = await temporary(other, `reel-director-${GONE}-a`, "something-else");
  await inWorkFolder(async () => {
    expect(await readdir(folder)).toHaveLength(4);
    clearWorkFolders();
  });
  expect((await readdir(folder)).sort()).toEqual([other, "something-else"].sort());
});

test("a folder that can't be removed is logged and doesn't keep the worker from starting", async () => {
  const folder = await temporary(`reel-director-${GONE}-a`, `reel-director-${GONE}-b`);
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(fs.rmSync).mockImplementationOnce(() => {
    throw new Error("permission denied");
  });
  clearWorkFolders();
  expect(log.mock.calls.join()).toContain("permission denied");
  expect(await readdir(folder)).toHaveLength(1);
});
