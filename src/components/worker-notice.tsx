/** Shown while something waits for the worker and none is connected. */
export function WorkerNotice() {
  return (
    <p className="notice" role="alert">
      The worker isn&apos;t running, and nothing is checked or built without it. Start it again with{" "}
      <code>pnpm worker</code>, or start its Docker container if you run it that way. What you
      uploaded is safe, and the worker goes on with it by itself.
    </p>
  );
}
