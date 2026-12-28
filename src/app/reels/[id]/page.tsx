import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { Shell } from "@/components/shell";
import { db } from "@/db/client";
import type { Part } from "@/db/schema";
import { isId } from "@/server/fields";
import { getReel, MAX_PART_SECONDS } from "@/server/scripts";
import { requireUser } from "@/server/session";
import { move, removePart, removeReel, save } from "./actions";

export const metadata: Metadata = { title: "Script" };

export default async function ScriptPage({ params }: PageProps<"/reels/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  const script = isId(id) ? await getReel(db(), user.id, id) : null;
  if (!script) notFound();
  const { reel, parts } = script;
  const total = parts.reduce((sum, part) => sum + part.targetSeconds, 0);

  return (
    <Shell title={reel.title}>
      <p className="lead">
        {parts.length} {parts.length === 1 ? "part" : "parts"}, about {total} seconds. Each part is
        filmed as its own clip.
      </p>
      <ol className="ideas">
        {parts.map((part, index) => (
          <li key={part.id} className="card stack" aria-labelledby={`part-${part.id}`}>
            <PartEditor part={part} index={index} last={index === parts.length - 1} />
          </li>
        ))}
      </ol>
      <details>
        <summary>Delete this reel</summary>
        <p>This deletes the script. The idea stays in your saved ideas.</p>
        <ActionForm action={removeReel} pending="Deleting">
          <input type="hidden" name="reel" value={reel.id} />
          <button className="button danger">Delete reel</button>
        </ActionForm>
      </details>
    </Shell>
  );
}

function PartEditor({ part, index, last }: { part: Part; index: number; last: boolean }) {
  const { words, shot, framing, targetSeconds } = part;
  const name = `part ${index + 1}`;
  return (
    <>
      <div className="row spread">
        <h2 id={`part-${part.id}`}>Part {index + 1}</h2>
        <ActionForm action={move}>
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

      <ActionForm action={save} pending="Working on it.">
        <input type="hidden" name="part" value={part.id} />
        {/* A new key when the saved text changes shows a rewrite. Moving a part keeps
            whatever is typed but not saved yet. */}
        <div key={JSON.stringify([words, shot, framing, targetSeconds])} className="stack">
          <label>
            Say
            <textarea name="words" rows={2} maxLength={2000} defaultValue={words} />
          </label>
          <label>
            Film
            <textarea name="shot" rows={1} maxLength={1000} defaultValue={shot} />
          </label>
          <div className="fields">
            <label>
              Framing
              <input name="framing" maxLength={1000} defaultValue={framing} />
            </label>
            <label>
              Seconds
              <input
                name="targetSeconds"
                type="number"
                min={1}
                max={MAX_PART_SECONDS}
                required
                defaultValue={targetSeconds}
              />
            </label>
          </div>
          <button className="button quiet">Save {name}</button>
          <details>
            <summary>Rewrite {name}</summary>
            <div className="stack">
              <label>
                What should change? (optional)
                <input name="request" maxLength={1000} autoComplete="off" />
              </label>
              <button className="button" name="intent" value="rewrite">
                Rewrite
              </button>
            </div>
          </details>
        </div>
      </ActionForm>

      <details>
        <summary>Delete {name}</summary>
        <ActionForm action={removePart} pending="Deleting">
          <input type="hidden" name="part" value={part.id} />
          <button className="button danger">Delete part</button>
        </ActionForm>
      </details>
    </>
  );
}
