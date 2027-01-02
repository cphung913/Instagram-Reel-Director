"use client";

import Link from "next/link";
import { forgetUpload, useUploadsElsewhere } from "./uploads";

/** Uploads that go on, or failed, while the page doesn't show their part. */
export function UploadsElsewhere() {
  const uploads = useUploadsElsewhere();
  if (!uploads.length) return null;
  return (
    <ul className="stack" aria-label="Uploads">
      {uploads.map(({ partId, page, name, progress, error }) => (
        <li key={partId} className="card stack">
          {error ? (
            <>
              <p role="alert">
                The take for {name} didn&apos;t upload. {error}
              </p>
              <div className="row">
                <Link href={page} className="button">
                  Go to filming
                </Link>
                <button className="button quiet" onClick={() => forgetUpload(partId)}>
                  Dismiss
                </button>
              </div>
            </>
          ) : (
            <>
              <p>
                Uploading a take for <Link href={page}>{name}</Link>. Keep this tab open.
              </p>
              <progress value={progress} aria-label={`Upload for ${name}`} />
            </>
          )}
        </li>
      ))}
    </ul>
  );
}
