import { useSyncExternalStore } from "react";

const noChanges = () => () => {};

/**
 * False until the page's scripts run. Until then a tap on a form would reload the page and lose
 * what was typed, and a chosen file would be ignored, so controls stay off.
 */
export const useReady = () =>
  useSyncExternalStore(
    noChanges,
    () => true,
    () => false,
  );
