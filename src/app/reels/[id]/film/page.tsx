import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { TakeCritique } from "@/components/take-critique";
import { AutoRefresh } from "@/components/auto-refresh";
import { ClipUpload } from "@/components/clip-upload";
import { Fold } from "@/components/fold";
import { Gaps } from "@/components/gaps";
import { ReelSteps, stepPath } from "@/components/reel-steps";
import { Shell } from "@/components/shell";
import { WorkerNotice } from "@/components/worker-notice";
import { db } from "@/db/client";
import type { Clip, Part } from "@/db/schema";
import {
  beingWatched,
  canAskForCritique,
  canRetry,
  listClips,
  scriptChanged,
} from "@/server/clips";
import { isId } from "@/server/fields";
import { isWorking } from "@/server/one-at-a-time";
import { workerIsRunning } from "@/server/queue";
import { getReel } from "@/server/scripts";
import { requireUser } from "@/server/session";
import { choose, critique, remove, retry } from "./actions";

export const metadata: Metadata = { title: "Film" };

export default async function FilmPage({ params }: PageProps<"/reels/[id]/film">) {
  const user = await requireUser();
  const { id } = await params;
  const script = isId(id) ? await getReel(db(), user.id, id) : null;
  if (!script) notFound();
  const { reel, parts } = script;
  const clips = await listClips(
    db(),
    parts.map((part) => part.id),
  );
  const chosen = parts.filter((part) => part.chosenClipId).length;
  const waiting = clips.some((clip) => clip.status === "processing" || beingWatched(clip));
  const noWorker = waiting && !(await workerIsRunning(db()));

  return (
    <Shell title={reel.title} working={isWorking(user)}>
      <ReelSteps reelId={reel.id} current="film" />
      <div className="stack">
        <p>
          Film each part below and upload the video. Basic checks look at sound, length, resolution
          and whether you filmed upright. Then AI watches the take and tells you what to change.
        </p>
        <p className="muted">
          Every take is sent to Google Gemini for this. On its free plan, Google may use your videos
          to improve its products, and people there may watch them.
        </p>
        <Link href={stepPath(reel.id, "script")} className="button quiet">
          Edit script
        </Link>
      </div>
      <p>
        {chosen} of {parts.length} parts have a take to use.
      </p>
      {waiting && <AutoRefresh />}
      {noWorker && <WorkerNotice />}
      <ol className="ideas">
        {parts.map((part, index) => {
          const takes = clips.filter((clip) => clip.partId === part.id);
          return (
            <li key={part.id} className="card stack" aria-labelledby={`part-${part.id}`}>
              <h2 id={`part-${part.id}`}>Part {index + 1}</h2>
              {part.words && <p className="line">{part.words}</p>}
              <p className="muted">
                {[part.shot, part.framing, `about ${part.targetSeconds} seconds`]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              <Gaps part={part}>
                <Link href={`${stepPath(reel.id, "script")}#part-${part.id}`}>Fill it in</Link>
              </Gaps>
              <ClipUpload
                partId={part.id}
                page={stepPath(reel.id, "film")}
                name={`part ${index + 1} of “${reel.title}”`}
                label={takes.length ? "Add another take" : "Add a take"}
              />
              {takes.length > 0 && (
                <ul className="ideas">
                  {takes.map((clip, i) => (
                    <li key={clip.id} className="take">
                      <Take
                        clip={clip}
                        part={part}
                        number={takes.length - i}
                        newest={i === 0}
                        noWorker={noWorker}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ol>
      {chosen === parts.length && (
        <Link href={stepPath(reel.id, "finish")} className="button">
          Finish the reel
        </Link>
      )}
    </Shell>
  );
}

type TakeProps = { clip: Clip; part: Part; number: number; newest: boolean; noWorker: boolean };

/** Folded away unless it is in the reel or the newest, so the page stays short. */
function Take({ clip, part, number, newest, noWorker }: TakeProps) {
  const inUse = part.chosenClipId === clip.id;
  return (
    <Fold open={inUse || newest}>
      <summary>
        <div className="row">
          <h3>Take {number}</h3>
          <TakeStatus clip={clip} />
          {scriptChanged(clip, part) && <span className="badge">Script changed</span>}
          {inUse && <span className="badge">In the reel</span>}
        </div>
      </summary>
      <div className="stack">
        <TakeBody clip={clip} number={number} inUse={inUse} noWorker={noWorker} />
        <details>
          <summary>Delete take {number}</summary>
          <p>
            This deletes the video and its feedback. It can&apos;t be undone. A finished reel with
            this take in it stays until you build a new one.
            {inUse && " If another take passed the basic checks, the newest one replaces it."}
          </p>
          <ActionForm action={remove} pending="Deleting">
            <input type="hidden" name="clip" value={clip.id} />
            <button className="button danger">Delete take</button>
          </ActionForm>
        </details>
      </div>
    </Fold>
  );
}

function TakeStatus({ clip }: { clip: Clip }) {
  if (canRetry(clip)) return <span className="badge again">Couldn&apos;t be checked</span>;
  if (clip.status === "processing") return <span className="badge">Not checked yet</span>;
  if (clip.problems.length) return <span className="badge again">Try again</span>;
  return <span className="badge good">Basic checks passed</span>;
}

type BodyProps = { clip: Clip; number: number; inUse: boolean; noWorker: boolean };

function TakeBody({ clip, number, inUse, noWorker }: BodyProps) {
  return (
    <>
      {clip.status === "processing" && !canRetry(clip) && (
        <p className="muted">
          {noWorker
            ? "This take waits for the worker."
            : "Checking this take. You can close the page and come back."}
        </p>
      )}
      {canRetry(clip) && (
        <>
          <p>{clip.error ?? "Checking this take has stalled."}</p>
          <ActionForm action={retry}>
            <input type="hidden" name="clip" value={clip.id} />
            <button className="button quiet">Check it again</button>
          </ActionForm>
        </>
      )}
      {clip.status === "ready" && (
        <>
          {clip.problems.length > 0 && (
            <ul className="fixes">
              {clip.problems.map((problem) => (
                <li key={problem.kind}>{problem.fix}</li>
              ))}
            </ul>
          )}
          {clip.tips.map((tip) => (
            <p key={tip} className="muted">
              Tip: {tip}
            </p>
          ))}
          <video
            src={`/api/clips/${clip.id}/video`}
            controls
            playsInline
            preload="metadata"
            aria-label={`Take ${number}`}
          />
          {beingWatched(clip) && (
            <p className="muted">
              {noWorker ? "AI feedback waits for the worker." : "AI is watching this take."} You can
              use it or film on meanwhile.
            </p>
          )}
          {clip.critiqueStatus === "ready" && clip.critique && (
            <TakeCritique critique={clip.critique} number={number} />
          )}
          {canAskForCritique(clip) && (
            <>
              <p>
                {clip.critiqueStatus === null
                  ? "AI hasn't watched this take."
                  : `No AI feedback on this take. ${clip.critiqueError ?? "Watching it has stalled."}`}
              </p>
              <ActionForm action={critique}>
                <input type="hidden" name="clip" value={clip.id} />
                <button className="button quiet">Get AI feedback</button>
              </ActionForm>
            </>
          )}
          {!inUse && (
            <ActionForm action={choose}>
              <input type="hidden" name="clip" value={clip.id} />
              <button className="button quiet">
                {clip.problems.length ? "Use it anyway" : "Use this take"}
              </button>
            </ActionForm>
          )}
        </>
      )}
    </>
  );
}
