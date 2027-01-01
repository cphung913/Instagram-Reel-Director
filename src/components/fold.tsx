"use client";

import { useEffect, useRef, useState } from "react";

/** Details that follow `open` when it changes, but never fold away a video that is playing. */
export function Fold({ open, children }: { open: boolean; children: React.ReactNode }) {
  const details = useRef<HTMLDetailsElement>(null);
  // Only the first value is rendered, so that React doesn't change it later.
  const [first] = useState(open);
  useEffect(() => {
    const videos = [...details.current!.querySelectorAll("video")];
    if (open || videos.every((video) => video.paused)) details.current!.open = open;
  }, [open]);
  return (
    <details ref={details} open={first}>
      {children}
    </details>
  );
}
