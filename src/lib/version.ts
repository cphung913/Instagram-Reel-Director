import { readFile } from "node:fs/promises";
import path from "node:path";

/** The commit this copy was built from. The deploy workflow writes version.txt. */
export async function appVersion(file = path.join(process.cwd(), "version.txt")): Promise<string> {
  try {
    return (await readFile(file, "utf8")).trim() || "dev";
  } catch {
    return "dev";
  }
}
