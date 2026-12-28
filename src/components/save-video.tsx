"use client";

import { useState, useSyncExternalStore } from "react";

const noChanges = () => () => {};
/** Only some browsers, mostly on phones, can hand a video to other apps. */
const canShareVideo = () =>
  Boolean(navigator.canShare?.({ files: [new File([], "reel.mp4", { type: "video/mp4" })] }));

export function SaveVideo({ src, name }: { src: string; name: string }) {
  const canShare = useSyncExternalStore(noChanges, canShareVideo, () => false);
  const [file, setFile] = useState<File>();
  const [state, setState] = useState<"idle" | "fetching" | "ready">("idle");
  const [error, setError] = useState<string>();

  async function share() {
    setError(undefined);
    let video = file;
    if (!video) {
      setState("fetching");
      try {
        const response = await fetch(src);
        if (!response.ok) throw new Error();
        video = new File([await response.blob()], name, { type: "video/mp4" });
        setFile(video);
      } catch {
        setState("idle");
        return setError("The video couldn't be fetched. Check your signal and try again.");
      }
    }
    setState("ready");
    try {
      await navigator.share({ files: [video] });
    } catch (problem) {
      // Closing the menu isn't a problem. Phones also refuse to open it by themselves when
      // fetching took long, and then the button is there for a second tap.
      const known = ["AbortError", "NotAllowedError"].includes((problem as Error).name);
      if (!known) setError("Sharing didn't work. Use Download instead.");
    }
  }

  return (
    <div className="stack">
      <div className="row">
        {canShare && (
          <button className="button" onClick={share} disabled={state === "fetching"}>
            {state === "ready" ? "Open the share menu" : "Save or share"}
          </button>
        )}
        <a className={canShare ? "button quiet" : "button"} href={`${src}?download`}>
          Download
        </a>
      </div>
      <p role="status" className="form-status">
        {state === "fetching" && "Getting the video ready to share."}
      </p>
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
