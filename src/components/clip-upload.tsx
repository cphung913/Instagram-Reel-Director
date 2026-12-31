"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { MAX_CLIP_BYTES, MAX_CLIP_MB, PIECE_BYTES, pieceSizes } from "@/clip-size";
import { useReady } from "./use-ready";

/** Waits before sending again after a dropped connection, in seconds. */
const WAITS = [1, 4, 10];

/** A failure that may pass by itself, unlike a refusal. */
class Interrupted extends Error {}

function send(
  method: "PUT" | "POST",
  url: string,
  body: Blob | string,
  onProgress?: (bytes: number) => void,
) {
  // XMLHttpRequest, because fetch can't report how much has been sent.
  return new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open(method, url);
    request.responseType = "json";
    request.timeout = 4 * 60 * 1000;
    request.upload.onprogress = (event) => onProgress?.(event.loaded);
    request.onload = () => {
      if (request.status < 300) return resolve();
      const answer = request.response as { error?: string } | null;
      const message = answer?.error ?? "The upload didn't go through.";
      reject(request.status < 500 ? new Error(message) : new Interrupted(message));
    };
    request.onerror = request.ontimeout = () =>
      reject(
        new Interrupted("The connection dropped. Check your signal and choose the clip again."),
      );
    request.send(body);
  });
}

async function patiently(attempt: () => Promise<void>) {
  for (const seconds of WAITS)
    try {
      return await attempt();
    } catch (error) {
      if (!(error instanceof Interrupted)) throw error;
      await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
    }
  await attempt();
}

async function sendClip(partId: string, file: File, onProgress: (fraction: number) => void) {
  if (!file.size) throw new Error("That file is empty.");
  if (file.size > MAX_CLIP_BYTES)
    throw new Error(`That file is over ${MAX_CLIP_MB} MB. Film a shorter take or in 1080p.`);
  const url = `/api/parts/${partId}/clips/${crypto.randomUUID()}`;
  for (const [i, size] of pieceSizes(file.size).entries()) {
    const start = i * PIECE_BYTES;
    const piece = file.slice(start, start + size);
    await patiently(() =>
      send("PUT", `${url}?piece=${i}`, piece, (sent) =>
        onProgress(Math.min((start + sent) / file.size, 1)),
      ),
    );
  }
  await patiently(() => send("POST", url, JSON.stringify({ bytes: file.size })));
}

export function ClipUpload({ partId, label }: { partId: string; label: string }) {
  const router = useRouter();
  const ready = useReady();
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
      await sendClip(partId, file, setProgress);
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
          disabled={uploading || !ready}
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
