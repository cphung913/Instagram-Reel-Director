import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { AutoRefresh } from "@/components/auto-refresh";
import { ReelSteps } from "@/components/reel-steps";
import { SaveVideo } from "@/components/save-video";
import { Shell } from "@/components/shell";
import { WorkerNotice } from "@/components/worker-notice";
import { db } from "@/db/client";
import { listClips, scriptChanged } from "@/server/clips";
import { fileName, listExports } from "@/server/exports";
import { isId } from "@/server/fields";
import { isWorking } from "@/server/one-at-a-time";
import { isStuck, workerIsRunning } from "@/server/queue";
import { getReel, isMadeOf } from "@/server/scripts";
import { requireUser } from "@/server/session";
import { buildReel } from "./actions";

export const metadata: Metadata = { title: "Finish" };

export default async function FinishPage({ params }: PageProps<"/reels/[id]/finish">) {
  const user = await requireUser();
  const { id } = await params;
  const script = isId(id) ? await getReel(db(), user.id, id) : null;
  if (!script) notFound();
  const { reel, parts } = script;
  const missing = parts.flatMap((part, i) => (part.chosenClipId ? [] : [i + 1]));
  const [exports, clips] = await Promise.all([
    listExports(db(), reel.id),
    listClips(
      db(),
      parts.map((part) => part.id),
    ),
  ]);
  const outdated = parts.flatMap((part, i) => {
    const take = clips.find((clip) => clip.id === part.chosenClipId);
    return take && scriptChanged(take, part) ? [i + 1] : [];
  });

  const latest = exports[0];
  const stuck = latest && isStuck(latest);
  const building = latest?.status === "processing" && !stuck;
  const noWorker = latest?.status === "processing" && !(await workerIsRunning(db()));
  const ready = exports.find((made) => made.status === "ready");
  const current = ready && isMadeOf(ready, parts);
  // A build that failed after the reel went back to how this video has it doesn't matter any more.
  const failed = (stuck || latest?.status === "failed") && (!current || isMadeOf(latest, parts));

  return (
    <Shell title={reel.title} working={isWorking(user)}>
      <ReelSteps reelId={reel.id} current="finish" />
      {latest?.status === "processing" && <AutoRefresh />}
      {noWorker && <WorkerNotice />}
      {building && !noWorker && (
        <p role="status">
          Building your reel. This can take a few minutes. You can close the page and come back.
        </p>
      )}
      {failed && (
        <p className="notice" role="alert">
          {latest.error ?? "Building the reel has stalled."}
        </p>
      )}
      {outdated.length > 0 && (
        <p>
          The script of {numbered(outdated)} changed after you filmed{" "}
          {outdated.length === 1 ? "it" : "them"}, so the reel still has the old version.{" "}
          <Link href={`/reels/${reel.id}/film`}>
            Film {outdated.length === 1 ? "it" : "them"} again
          </Link>{" "}
          to put the change in.
        </p>
      )}
      {ready && (
        // A new video gets a new player and share button, which hold on to the old one otherwise.
        <section key={ready.id} aria-label="Finished reel" className="stack">
          {!current && <p>You changed the reel since this video was built.</p>}
          <video
            src={`/api/exports/${ready.id}/video`}
            controls
            playsInline
            preload="metadata"
            aria-label="Finished reel"
          />
          <SaveVideo src={`/api/exports/${ready.id}/video`} name={fileName(reel.title)} />
        </section>
      )}
      {current && !building && (
        <ActionForm action={buildReel} pending="Starting">
          <input type="hidden" name="reel" value={reel.id} />
          <button name="captions" value={ready.captions ? "no" : "yes"} className="button quiet">
            Build it again {ready.captions ? "without" : "with"} captions
          </button>
        </ActionForm>
      )}
      {!current &&
        !building &&
        (missing.length ? (
          <p>
            {capital(numbered(missing))} still {missing.length === 1 ? "needs" : "need"} a take.{" "}
            <Link href={`/reels/${reel.id}/film`}>Go to filming</Link>
          </p>
        ) : (
          <div className="stack">
            <p>
              Your takes are joined in script order. Silence before the first and after the last
              word of each take is cut, and the volume is evened out.
            </p>
            <ActionForm action={buildReel} pending="Starting" className="stack">
              <input type="hidden" name="reel" value={reel.id} />
              <label className="check">
                <input
                  type="checkbox"
                  name="captions"
                  value="yes"
                  defaultChecked={latest?.captions ?? true}
                />
                <span>
                  Add captions
                  <span className="muted">
                    {" "}
                    of what you say, in parts that have words. Only English works for now.
                  </span>
                </span>
              </label>
              <button className="button">
                {failed ? "Try again" : ready ? "Build it again" : "Build reel"}
              </button>
            </ActionForm>
          </div>
        ))}
    </Shell>
  );
}

const list = new Intl.ListFormat("en-US");
const numbered = (parts: number[]) =>
  `${parts.length === 1 ? "part" : "parts"} ${list.format(parts.map(String))}`;
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
