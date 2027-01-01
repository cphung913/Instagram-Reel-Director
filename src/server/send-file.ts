import type { Readable } from "node:stream";
import type { ByteRange, Storage } from "./storage/types";

/** `null` means the whole file, `"outside"` a range the file doesn't have. */
export function parseRange(header: string | null, size: number): ByteRange | null | "outside" {
  const match = header?.match(/^bytes=(\d*)-(\d*)$/);
  if (!match || (!match[1] && !match[2])) return null;
  const [, from, to] = match;
  const start = from ? Number(from) : Math.max(size - Number(to), 0);
  const end = from && to ? Math.min(Number(to), size - 1) : size - 1;
  return start > end || start >= size ? "outside" : { start, end };
}

/** Sends a stored video. Phones only play and skip through video sent in ranges. */
export async function sendVideo(
  storage: Storage,
  key: string,
  request: Request,
  downloadName?: string,
): Promise<Response> {
  const size = await storage.size(key);
  if (size === null) return new Response("Not found", { status: 404 });
  const range = parseRange(request.headers.get("range"), size);
  if (range === "outside")
    return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });

  const headers = new Headers({
    "Content-Type": "video/mp4",
    "Content-Length": String(range ? range.end - range.start + 1 : size),
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, no-store",
  });
  if (range) headers.set("Content-Range", `bytes ${range.start}-${range.end}/${size}`);
  if (downloadName) headers.set("Content-Disposition", `attachment; filename="${downloadName}"`);
  const file = await storage.read(key, range ?? undefined);
  return new Response(webStream(file), { status: range ? 206 : 200, headers });
}

/**
 * In place of `Readable.toWeb`, which throws where nothing can catch it when a viewer leaves while
 * a chunk waits to be sent. Here such a chunk only fails `pull`, which a cancelled stream ignores.
 */
function webStream(file: Readable): ReadableStream<Uint8Array> {
  const chunks = file[Symbol.asyncIterator]() as AsyncIterator<Uint8Array>;
  return new ReadableStream({
    async pull(controller) {
      const next = await chunks.next();
      if (next.done) controller.close();
      else controller.enqueue(next.value);
    },
    cancel() {
      file.destroy();
    },
  });
}
