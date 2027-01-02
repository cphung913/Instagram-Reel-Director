"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { startUpload, useUploads } from "./uploads";
import { useReady } from "./use-ready";

type Props = { partId: string; page: string; name: string; label: string };

export function ClipUpload({ label, ...target }: Props) {
  const router = useRouter();
  const ready = useReady();
  const upload = useUploads().find(({ partId }) => partId === target.partId);
  const uploading = Boolean(upload && !upload.error);
  const input = useRef<HTMLInputElement>(null);

  // Lets the same file be chosen again.
  useEffect(() => {
    if (!uploading) input.current!.value = "";
  }, [uploading]);

  return (
    <div className="stack">
      <label className="upload">
        {label}
        <input
          ref={input}
          type="file"
          accept="video/*"
          disabled={uploading || !ready}
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void startUpload(target, file, () => router.refresh());
          }}
        />
      </label>
      {upload && uploading && (
        <p role="status">
          <progress value={upload.progress} aria-label="Upload" />{" "}
          {upload.progress < 1
            ? `${Math.floor(upload.progress * 100)}%. You can look around here, but keep this tab open.`
            : "Saving"}
        </p>
      )}
      {upload?.error && (
        <p className="notice" role="alert">
          {upload.error}
        </p>
      )}
    </div>
  );
}
