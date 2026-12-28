"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

function send(url: string, file: File, onProgress: (fraction: number) => void) {
  // XMLHttpRequest, because fetch can't report how much has been sent.
  return new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("PUT", url);
    request.responseType = "json";
    request.upload.onprogress = (event) =>
      event.lengthComputable && onProgress(event.loaded / event.total);
    request.onload = () =>
      request.status < 300
        ? resolve()
        : reject(new Error(request.response?.error ?? "The upload didn't go through."));
    request.onerror = () =>
      reject(new Error("The connection dropped. Check your signal and choose the clip again."));
    request.send(file);
  });
}

export function ClipUpload({ partId, label }: { partId: string; label: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string>();
  const uploading = progress !== null;

  useEffect(() => {
    if (!uploading) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [uploading]);

  async function upload(file: File) {
    setError(undefined);
    setProgress(0);
    try {
      await send(`/api/parts/${partId}/clips`, file, setProgress);
      router.refresh();
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setProgress(null);
      // Lets the same file be chosen again.
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className="stack">
      <label className="upload">
        {label}
        <input
          ref={input}
          type="file"
          accept="video/*"
          disabled={uploading}
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void upload(file);
          }}
        />
      </label>
      {uploading && (
        <p role="status">
          <progress value={progress} aria-label="Upload" />{" "}
          {progress < 1 ? `${Math.floor(progress * 100)}%. Keep this page open.` : "Saving"}
        </p>
      )}
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
