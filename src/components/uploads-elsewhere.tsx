"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { forgetUpload, useUploads } from "./uploads";

/** Uploads that go on, or failed, while another page than their own is open. */
export function UploadsElsewhere() {
  const path = usePathname();
  const uploads = useUploads().filter(({ page }) => page !== path);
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
