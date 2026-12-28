import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { Readable } from "node:stream";
import { buffer, text } from "node:stream/consumers";
import { afterAll, beforeAll, expect, test } from "vitest";
import { parseEnv } from "@/env";
import { s3Storage } from "@/server/storage/s3";
import type { Storage } from "@/server/storage/types";

// A few lines of S3, enough to see that requests are formed and answers read correctly.
const objects = new Map<string, Buffer>();
const server = createServer(async (request, response) => {
  const url = new URL(request.url!, "http://localhost");
  const key = decodeURIComponent(url.pathname.replace(/^\/media\/?/, ""));
  const body = await buffer(request);
  const stored = objects.get(key);
  if (request.method === "PUT") {
    objects.set(key, body);
    response.setHeader("ETag", '"x"').end();
  } else if (request.method === "POST") {
    for (const [, name] of body.toString().matchAll(/<Key>([^<]*)<\/Key>/g)) objects.delete(name!);
    response.end("<DeleteResult/>");
  } else if (url.searchParams.has("list-type")) {
    const found = [...objects.keys()].filter((k) => k.startsWith(url.searchParams.get("prefix")!));
    // One at a time, to see that further pages are asked for.
    response.end(
      `<ListBucketResult>${found
        .slice(0, 1)
        .map((k) => `<Contents><Key>${k}</Key></Contents>`)
        .join("")}<IsTruncated>${found.length > 1}</IsTruncated>${
        found.length > 1 ? "<NextContinuationToken>more</NextContinuationToken>" : ""
      }</ListBucketResult>`,
    );
  } else if (!stored) {
    response.writeHead(404).end();
  } else {
    const range = request.headers.range?.match(/^bytes=(\d+)-(\d+)$/);
    const part = range ? stored.subarray(Number(range[1]), Number(range[2]) + 1) : stored;
    response.writeHead(range ? 206 : 200, { "Content-Length": part.length });
    response.end(request.method === "HEAD" ? undefined : part);
  }
});

let storage: Storage;
beforeAll(async () => {
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  storage = s3Storage(
    parseEnv({
      DATABASE_URL: "postgres://x",
      APP_URL: "http://localhost",
      SESSION_SECRET: "x".repeat(32),
      TOKEN_ENCRYPTION_KEY: "x".repeat(32),
      FAKE_SERVICES: "true",
      BUCKET: "media",
      ENDPOINT: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      ACCESS_KEY_ID: "id",
      SECRET_ACCESS_KEY: "secret",
    }),
  );
});
afterAll(() => server.close());

test("stores, reads in part, and deletes a folder without touching its neighbour", async () => {
  for (const key of ["users/1/a", "users/1/b", "users/10/c"])
    await storage.put(key, Readable.from([Buffer.from("0123456789")]), "video/mp4");
  expect(await storage.size("users/1/a")).toBe(10);
  expect(await storage.size("users/1/none")).toBeNull();
  expect(await text(await storage.read("users/1/a"))).toBe("0123456789");
  expect(await text(await storage.read("users/1/a", { start: 2, end: 4 }))).toBe("234");
  await storage.deletePrefix("users/1");
  expect([...objects.keys()]).toEqual(["users/10/c"]);
});
