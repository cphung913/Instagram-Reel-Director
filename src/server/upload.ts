import { Readable, Transform } from "node:stream";
import { UserError } from "./errors";

const tooBig = (megabytes: number) =>
  new UserError(`That file is over ${megabytes} MB. Film a shorter take or in 1080p.`);

/** The request's body as a stream that stops at the size limit, whatever the headers claimed. */
export function limitedBody(request: Request, megabytes: number): Readable {
  const limit = megabytes * 1024 * 1024;
  if (!request.body || request.headers.get("content-length") === "0")
    throw new UserError("That file is empty.");
  if (Number(request.headers.get("content-length")) > limit) throw tooBig(megabytes);

  let seen = 0;
  const counter = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      seen += chunk.length;
      done(seen > limit ? tooBig(megabytes) : null, chunk);
    },
  });
  const source = Readable.fromWeb(request.body as Parameters<typeof Readable.fromWeb>[0]);
  // A dropped connection must fail the upload, not end it early as if it were complete.
  source.on("error", (error) => counter.destroy(error));
  counter.on("close", () => source.destroy());
  return source.pipe(counter);
}
