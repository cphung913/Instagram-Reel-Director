import { useSyncExternalStore } from "react";
import { MAX_CLIP_BYTES, MAX_CLIP_MB, PIECE_BYTES, pieceSizes } from "@/clip-size";

/** One file on its way, or one that didn't make it. */
export type Upload = {
  partId: string;
  /** The filming page with its part. */
  page: string;
  /** What to call the part on other pages. */
  name: string;
  /** From 0 to 1. */
  progress: number;
  error?: string;
};

/**
 * The uploads of this tab, at most one for each part. They are kept here and not in a page, because
 * they go on when the user opens another one.
 */
let uploads: Upload[] = [];
const none: Upload[] = [];
const listeners = new Set<() => void>();

const isRunning = (upload: Upload) => !upload.error;
const warn = (event: BeforeUnloadEvent) => event.preventDefault();

function replace(partId: string, upload?: Upload) {
  uploads = [...uploads.filter((other) => other.partId !== partId), ...(upload ? [upload] : [])];
  // Closing the tab or reloading it is what ends an upload.
  if (uploads.some(isRunning)) window.addEventListener("beforeunload", warn);
  else window.removeEventListener("beforeunload", warn);
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const useUploads = () =>
  useSyncExternalStore(
    subscribe,
    () => uploads,
    () => none,
  );

export const forgetUpload = (partId: string) => replace(partId);

/** Sends a file and calls `onDone` when it has arrived, whichever page is open by then. */
export async function startUpload(
  target: Pick<Upload, "partId" | "page" | "name">,
  file: File,
  onDone: () => void,
) {
  const show = (state: Pick<Upload, "progress" | "error">) =>
    replace(target.partId, { ...target, ...state });
  show({ progress: 0 });
  try {
    await sendClip(target.partId, file, (progress) => show({ progress }));
    replace(target.partId);
    onDone();
  } catch (problem) {
    show({ progress: 0, error: (problem as Error).message });
  }
}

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
