"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { readUnsaved, savers } from "./unsaved";

/** After any of these, the next tap tries to save again. */
const CHANGES = ["input", "submit", "reset"];

/** The link this click would follow in this tab, unless it leads nowhere new. */
function followed(event: MouseEvent): HTMLAnchorElement | null {
  if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  const link = event.target instanceof Element && event.target.closest("a");
  if (!link || !link.href || link.target || link.origin !== location.origin) return null;
  return link.pathname === location.pathname ? null : link;
}

/**
 * Saves what was typed when a link leads away from it. If that fails, the first tap stays on the
 * page to show why, and the next one leaves.
 */
export function SaveBeforeLeaving() {
  const router = useRouter();
  const [refused, setRefused] = useState(false);

  useEffect(() => {
    let saving = false;
    const saveAndGo = async (saves: (() => Promise<boolean>)[], to: string) => {
      saving = true;
      const saved = await Promise.all(saves.map((save) => save()));
      saving = false;
      if (saved.every(Boolean)) router.push(to);
      else setRefused(true);
    };
    const onClick = (event: MouseEvent) => {
      const link = followed(event);
      const unsaved = [...savers].filter(([key]) => readUnsaved(key)).map(([, save]) => save);
      if (!link || refused || !unsaved.length) return;
      event.preventDefault();
      event.stopPropagation();
      if (!saving) void saveAndGo(unsaved, link.pathname + link.search + link.hash);
    };
    const again = () => setRefused(false);
    // On the window, to come before the link's own handler.
    window.addEventListener("click", onClick, true);
    for (const change of CHANGES) window.addEventListener(change, again);
    return () => {
      window.removeEventListener("click", onClick, true);
      for (const change of CHANGES) window.removeEventListener(change, again);
    };
  }, [refused, router]);

  return (
    refused && (
      <p className="notice stay" role="alert">
        Not saved yet. Tap again to leave anyway. What you typed will be here when you come back in
        this tab.
      </p>
    )
  );
}
