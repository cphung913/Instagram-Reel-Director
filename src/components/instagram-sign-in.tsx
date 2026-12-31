"use client";

import { useEffect } from "react";

const CHANNEL = "instagram-sign-in";

/**
 * Opens Meta's sign-in in a pop-up. It is a plain link underneath, so it still works in the same
 * tab on a phone, when the browser blocks pop-ups, and before the scripts have loaded.
 */
export function InstagramSignIn() {
  // Not `window.opener`: Meta's pages can cut the tie between the two windows.
  useEffect(() => {
    const channel = new BroadcastChannel(CHANNEL);
    // A full load, so nothing from before the sign-in is kept.
    channel.onmessage = ({ data }) =>
      window.location.assign(new URL(`/${data}`, window.location.href));
    return () => channel.close();
  }, []);

  return (
    <a
      className="button"
      href="/api/auth/instagram"
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey) return;
        // Phones open a pop-up as another tab, which is easy to get lost in.
        if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
        const [width, height] = [600, 760];
        const left = Math.round(window.screenX + (window.outerWidth - width) / 2);
        const top = Math.round(window.screenY + (window.outerHeight - height) / 2);
        const popup = window.open(
          "/api/auth/instagram?popup",
          CHANNEL,
          `popup,width=${width},height=${height},left=${left},top=${top}`,
        );
        if (!popup) return;
        event.preventDefault();
        popup.focus();
      }}
    >
      Continue with Instagram
    </a>
  );
}

/** Runs in the pop-up: hands the answer to the page behind it, then closes. */
export function FinishSignIn() {
  useEffect(() => {
    const channel = new BroadcastChannel(CHANNEL);
    channel.postMessage(window.location.search);
    channel.close();
    window.close();
  }, []);
  return null;
}
