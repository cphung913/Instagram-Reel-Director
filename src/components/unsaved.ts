import { useSyncExternalStore } from "react";

/**
 * What was typed and isn't saved yet, kept in the browser tab. It survives a reload, the back button
 * and a failed save, and is gone once the tab is closed.
 */
export type Unsaved = {
  /** The version of the saved text that the typing builds on, for forms that have one. */
  version?: number;
  fields: Record<string, string>;
};

const place = (key: string) => `unsaved:${key}`;

export function readUnsaved(key: string): Unsaved | null {
  const kept = sessionStorage.getItem(place(key));
  return kept ? (JSON.parse(kept) as Unsaved) : null;
}

export const forgetUnsaved = (key: string) => sessionStorage.removeItem(place(key));

/** Keeps one field. `null` means it is back to what is saved. */
export function keepUnsaved(key: string, name: string, text: string | null, version?: number) {
  const { fields, ...kept } = readUnsaved(key) ?? { version, fields: {} };
  delete fields[name];
  if (text !== null) fields[name] = text;
  if (Object.keys(fields).length)
    sessionStorage.setItem(place(key), JSON.stringify({ ...kept, fields }));
  else forgetUnsaved(key);
}

/** Forms on the page that keep what is typed, each with a way to save it. */
export const savers = new Map<string, () => Promise<boolean>>();

/** Forms whose typing is on its way to the server, also when their page was left meanwhile. */
const sending = new Set<string>();
const followers = new Set<() => void>();

export function markSending(key: string, on: boolean) {
  if (on) sending.add(key);
  else sending.delete(key);
  for (const follower of followers) follower();
}

const follow = (follower: () => void) => {
  followers.add(follower);
  return () => void followers.delete(follower);
};

export const useSending = (key: string | undefined) =>
  useSyncExternalStore(
    follow,
    () => key !== undefined && sending.has(key),
    () => false,
  );
