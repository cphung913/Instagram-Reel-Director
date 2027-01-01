"use client";

import { useEffect, useRef, useState } from "react";

/** Details that follow `open` when it changes, but never fold away a video that is playing. */
export function Fold({ open, children }: { open: boolean; children: React.ReactNode }) {
  const details = useRef<HTMLDetailsElement>(null);
  // Only the first value is rendered, so that React doesn't change it later.
  const [first] = useState(open);
  const followed = useRef(open);
  useEffect(() => {
    // Nothing changed. The user may have folded it themselves before the page's scripts ran.
    if (followed.current === open) return;
    followed.current = open;
    const videos = [...details.current!.querySelectorAll("video")];
    if (open || videos.every((video) => video.paused)) details.current!.open = open;
  }, [open]);
  return (
    <details ref={details} open={first}>
      {children}
    </details>
  );
}
