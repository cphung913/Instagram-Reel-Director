import type { Readable } from "node:stream";
import {
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  NotFound,
  S3Client,
} from "@aws-sdk/client-s3";
import { Upload } from "@aws-sdk/lib-storage";
import type { WorkerEnv } from "@/env";
import type { Storage } from "./types";

export function s3Storage(env: WorkerEnv): Storage {
  const Bucket = env.BUCKET!;
  const client = new S3Client({
    endpoint: env.ENDPOINT,
    region: env.REGION ?? "auto",
    // Newer AWS checksums aren't supported by every S3-compatible store.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
    credentials: { accessKeyId: env.ACCESS_KEY_ID!, secretAccessKey: env.SECRET_ACCESS_KEY! },
  });
  return {
    async put(Key, Body, ContentType) {
      // Uploads in pieces, so a large clip never sits in memory whole.
      await new Upload({ client, params: { Bucket, Key, Body, ContentType } }).done();
    },
    async size(Key) {
      try {
        const head = await client.send(new HeadObjectCommand({ Bucket, Key }));
        return head.ContentLength ?? null;
      } catch (error) {
        if (error instanceof NotFound) return null;
        throw error;
      }
    },
    async read(Key, range) {
      const Range = range && `bytes=${range.start}-${range.end}`;
      const object = await client.send(new GetObjectCommand({ Bucket, Key, Range }));
      return object.Body as Readable;
    },
    async deletePrefix(prefix) {
      let ContinuationToken: string | undefined;
      do {
        const page = await client.send(
          new ListObjectsV2Command({ Bucket, Prefix: `${prefix}/`, ContinuationToken }),
        );
        const Objects = (page.Contents ?? []).map(({ Key }) => ({ Key }));
        if (Objects.length) {
          const result = await client.send(
            new DeleteObjectsCommand({ Bucket, Delete: { Objects, Quiet: true } }),
          );
          if (result.Errors?.length)
            throw new Error(`Could not delete ${result.Errors.length} stored files`);
        }
        ContinuationToken = page.NextContinuationToken;
      } while (ContinuationToken);
    },
  };
}
