import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test } from "vitest";
import { appVersion } from "@/lib/version";

const folder = () => mkdtemp(path.join(tmpdir(), "version-"));

test("reads the commit written at deploy time", async () => {
  const file = path.join(await folder(), "version.txt");
  await writeFile(file, "abc123\n");
  expect(await appVersion(file)).toBe("abc123");
});

test("says dev when nothing was written", async () => {
  expect(await appVersion(path.join(await folder(), "missing.txt"))).toBe("dev");
});

test("says dev when the file is empty", async () => {
  const file = path.join(await folder(), "version.txt");
  await writeFile(file, "\n");
  expect(await appVersion(file)).toBe("dev");
});
