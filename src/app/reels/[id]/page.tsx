import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, SavedInput, SavedText, SavedVersion } from "@/components/action-form";
import { Gaps } from "@/components/gaps";
import { ReelSteps } from "@/components/reel-steps";
import { Shell } from "@/components/shell";
import { db } from "@/db/client";
import type { Part } from "@/db/schema";
import { listClips } from "@/server/clips";
import { isId } from "@/server/fields";
import { isWorking } from "@/server/one-at-a-time";
import { getReel, MAX_LENGTH, MAX_PART_SECONDS, MAX_PARTS, rewrittenParts } from "@/server/scripts";
import { requireUser } from "@/server/session";
import type { PartText } from "@/server/writer/types";
import { add, move, removePart, removeReel, save } from "./actions";

/** About one or two sentences. */
const NEW_PART_SECONDS = 5;

export const metadata: Metadata = { title: "Script" };

export default async function ScriptPage({ params }: PageProps<"/reels/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  const script = isId(id) ? await getReel(db(), user.id, id) : null;
  if (!script) notFound();
  const { reel, parts } = script;
  const [clips, rewritten] = await Promise.all([
    listClips(
      db(),
      parts.map((part) => part.id),
    ),
    rewrittenParts(db(), user.id, parts),
  ]);
  const total = parts.reduce((sum, part) => sum + part.targetSeconds, 0);

  return (
    <Shell title={reel.title} working={isWorking(user)}>
      <ReelSteps reelId={reel.id} current="script" />
      <p>
        {parts.length} {parts.length === 1 ? "part" : "parts"}, about {total} seconds. Each part is
        filmed as its own clip.
      </p>
      <ol className="ideas">
        {parts.map((part, index) => (
          <li key={part.id} className="card stack" aria-labelledby={`part-${part.id}`}>
            <PartEditor
              part={part}
              index={index}
              last={index === parts.length - 1}
              rewritten={rewritten.has(part.id)}
              takes={clips.filter((clip) => clip.partId === part.id).length}
            />
          </li>
        ))}
      </ol>
      {parts.length < MAX_PARTS ? (
        <ActionForm
          action={add}
          className="card stack"
          pending="Adding it"
          keep={`new-part-${reel.id}`}
        >
          <SavedVersion name="id" saved={randomUUID()} />
          <input type="hidden" name="besides" value={parts[0]!.id} />
          <details>
            <summary>Add a part</summary>
            <div className="stack" role="group" aria-label="New part">
              <PartFields words="" shot="" framing="" targetSeconds={NEW_PART_SECONDS} />
              <button className="button">Add part</button>
            </div>
          </details>
        </ActionForm>
      ) : (
        <p className="muted">A reel can have at most {MAX_PARTS} parts.</p>
      )}
      <Link href={`/reels/${reel.id}/film`} className="button">
        Go to filming
      </Link>
      <details>
        <summary>Delete this reel</summary>
        <p>
          This deletes the script and every take.
          {reel.ideaId && " The idea stays in your saved ideas."} What you changed in the script is
          still used to learn how you write.
        </p>
        <ActionForm action={removeReel} pending="Deleting">
          <input type="hidden" name="reel" value={reel.id} />
          <button className="button danger">Delete reel</button>
        </ActionForm>
      </details>
    </Shell>
  );
}

function PartFields({ words, shot, framing, targetSeconds }: PartText) {
  return (
    <>
      <label>
        Say
        <SavedText name="words" rows={2} maxLength={MAX_LENGTH.words} saved={words} />
      </label>
      <label>
        Film
        <SavedText name="shot" rows={1} maxLength={MAX_LENGTH.shot} saved={shot} />
      </label>
      <div className="fields">
        <label>
          Framing
          <SavedInput name="framing" maxLength={MAX_LENGTH.framing} saved={framing} />
        </label>
        <label>
          Seconds
          <SavedInput
            name="targetSeconds"
            type="number"
            min={1}
            max={MAX_PART_SECONDS}
            required
            saved={String(targetSeconds)}
          />
        </label>
      </div>
    </>
  );
}

type PartProps = { part: Part; index: number; last: boolean; rewritten: boolean; takes: number };

function PartEditor({ part, index, last, rewritten, takes }: PartProps) {
  const name = `part ${index + 1}`;
  return (
    <>
      <div className="row spread">
        <h2 id={`part-${part.id}`}>Part {index + 1}</h2>
        <ActionForm action={move} pending="Waiting for the last change">
          <input type="hidden" name="part" value={part.id} />
          <div className="row">
            <button
              className="button quiet"
              name="by"
              value="up"
              disabled={index === 0}
              aria-label={`Move ${name} up`}
            >
              Up
            </button>
            <button
              className="button quiet"
              name="by"
              value="down"
              disabled={last}
              aria-label={`Move ${name} down`}
            >
              Down
            </button>
          </div>
        </ActionForm>
      </div>
      <Gaps part={part} />

      <ActionForm
        action={save}
        className="stack"
        pending="Working on it. A rewrite can take a minute."
        keep={`part-${part.id}`}
      >
        <input type="hidden" name="part" value={part.id} />
        <SavedVersion name="version" saved={part.version} />
        <PartFields {...part} />
        <div className="row">
          <button className="button quiet">Save {name}</button>
          {rewritten && (
            <button className="button quiet" name="intent" value="undo" formNoValidate>
              Undo rewrite
            </button>
          )}
        </div>
        <details>
          <summary>Rewrite {name}</summary>
          <div className="stack">
            <label>
              What should change? (optional)
              {/* Not an input, where Enter would press Save. */}
              <textarea name="request" rows={1} maxLength={1000} />
            </label>
            <button className="button" name="intent" value="rewrite">
              Rewrite
            </button>
          </div>
        </details>
      </ActionForm>

      <details>
        <summary>Delete {name}</summary>
        {takes > 0 && (
          <p>
            This also deletes its {takes === 1 ? "take" : `${takes} takes`}. It can&apos;t be
            undone.
          </p>
        )}
        <ActionForm action={removePart} pending="Deleting">
          <input type="hidden" name="part" value={part.id} />
          <input type="hidden" name="takes" value={takes} />
          <button className="button danger">Delete part</button>
        </ActionForm>
      </details>
    </>
  );
}
