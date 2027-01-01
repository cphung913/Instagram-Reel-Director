"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AutoRefresh } from "./auto-refresh";
import { isWaiting } from "./use-answer";

/** Says that slow work goes on after a reload or on another page, and shows when it is over. */
export function StillWorking({ working }: { working: boolean }) {
  const [seen, setSeen] = useState(working);
  if (working && !seen) setSeen(true);
  const router = useRouter();
  // The back button shows a page as it was before the work began.
  useEffect(() => {
    if (isWaiting()) router.refresh();
  }, [router]);
  return (
    <div role="status" className="still-working">
      {working && (
        <p>
          Still working on what you last asked for. It shows up where you asked for it, without a
          reload. You can look around meanwhile.
          <AutoRefresh />
        </p>
      )}
      {/* The page can't know whether it worked out, because only the form is told. */}
      {seen && !working && (
        <p>
          Your last request has finished. If nothing new is there, it didn&apos;t work out. Please
          ask again.
        </p>
      )}
    </div>
  );
}
