import { Readable } from "node:stream";
import { buffer } from "node:stream/consumers";
import { expect, test } from "vitest";
import { parseRange, sendVideo } from "@/server/send-file";
import { limitedBody } from "@/server/upload";
import { read, temporaryStorage } from "../support/media";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

test.each([
  [null, null],
  ["bytes=0-3", { start: 0, end: 3 }],
  ["bytes=4-", { start: 4, end: 9 }],
  ["bytes=-2", { start: 8, end: 9 }],
  ["bytes=-50", { start: 0, end: 9 }],
  ["bytes=5-500", { start: 5, end: 9 }],
  ["bytes=10-", "outside"],
  ["bytes=5-2", "outside"],
  ["bytes=-", null],
  ["items=0-3", null],
])("range %s of ten bytes", (header, expected) => {
  expect(parseRange(header, 10)).toEqual(expected);
});

test("videos are sent whole, in ranges, or not at all", async () => {
  const storage = await temporaryStorage();
  const file = path.join(await mkdtemp(path.join(tmpdir(), "send-")), "x");
  await writeFile(file, "0123456789");
  await storage.put("a/video.mp4", read(file), "video/mp4");
  const get = (range?: string, name?: string) =>
    sendVideo(
      storage,
      "a/video.mp4",
      new Request("http://localhost", { headers: range ? { range } : {} }),
      name,
    );

  const whole = await get(undefined, "reel.mp4");
  expect(whole.status).toBe(200);
  expect(whole.headers.get("content-disposition")).toContain("reel.mp4");
  expect(await whole.text()).toBe("0123456789");
  const some = await get("bytes=2-4");
  expect([some.status, some.headers.get("content-range"), await some.text()]).toEqual([
    206,
    "bytes 2-4/10",
    "234",
  ]);
  expect((await get("bytes=99-")).status).toBe(416);
  const missing = await sendVideo(storage, "a/none", new Request("http://localhost"));
  expect(missing.status).toBe(404);
});

test("leaving while a video loads closes the file and raises no error", async () => {
  const uncaught: unknown[] = [];
  const note = (error: unknown) => void uncaught.push(error);
  process.on("uncaughtException", note);
  const storage = await temporaryStorage();
  const file = new Readable({
    read() {
      // Endless, so some still waits to be sent when the viewer leaves.
      this.push(Buffer.alloc(64 * 1024));
    },
  });
  const stored = { ...storage, size: async () => 1000, read: async () => file };
  const response = await sendVideo(stored, "a/video.mp4", new Request("http://localhost"));
  const viewer = response.body!.getReader();
  await viewer.read();
  await viewer.read();
  await viewer.cancel();
  await new Promise((resolve) => setTimeout(resolve, 20));
  process.off("uncaughtException", note);
  expect(uncaught).toEqual([]);
  expect(file.destroyed).toBe(true);
});

// Passes before: nothing covered storage that fails halfway through a video.
test("a video that breaks off in storage fails for the viewer too", async () => {
  const storage = await temporaryStorage();
  const file = Readable.from(
    (async function* () {
      yield Buffer.alloc(100);
      throw new Error("bucket is down");
    })(),
  );
  const stored = { ...storage, size: async () => 1000, read: async () => file };
  const response = await sendVideo(stored, "a/video.mp4", new Request("http://localhost"));
  await expect(response.arrayBuffer()).rejects.toThrow("bucket is down");
});

const upload = (body: BodyInit | null, headers = {}) =>
  new Request("http://localhost", { method: "PUT", body, headers, duplex: "half" } as RequestInit);

test("an upload stops at the size limit even when its headers lie", async () => {
  const megabyte = new Uint8Array(1024 * 1024);
  expect(await buffer(limitedBody(upload(megabyte), megabyte.length))).toHaveLength(
    megabyte.length,
  );
  await expect(
    buffer(limitedBody(upload(new Uint8Array(megabyte.length + 1)), megabyte.length)),
  ).rejects.toThrow("too large");
  expect(() => limitedBody(upload("x", { "content-length": "2000000" }), 1000)).toThrow(
    "too large",
  );
  expect(() => limitedBody(upload(null), 1)).toThrow("empty");
});

test("an upload that breaks off fails instead of being kept", async () => {
  const broken = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(10));
      controller.error(new Error("connection lost"));
    },
  });
  await expect(buffer(limitedBody(upload(broken), 1))).rejects.toThrow("connection lost");
});
