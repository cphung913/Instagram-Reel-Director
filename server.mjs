// The website in production: "next start", but with time for a large clip on a slow connection.
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import next from "next";

/** Node gives up on a request after five minutes, which cuts off an upload from a phone. */
const UPLOAD_MS = 60 * 60 * 1000;

export const createAppServer = (handler) => createServer({ requestTimeout: UPLOAD_MS }, handler);

async function main() {
  const port = Number(process.env.PORT ?? 3000);
  const app = next({ dev: false, port });
  await app.prepare();
  const server = createAppServer(app.getRequestHandler());
  server.listen(port, () => console.log(`Ready on port ${port}`));
  for (const signal of ["SIGTERM", "SIGINT"])
    process.once(signal, () => {
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 10_000).unref();
    });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
