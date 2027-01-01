import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionForm, SavedText } from "@/components/action-form";
import { covers } from "@/components/covers";
import { stepPath } from "@/components/reel-steps";
import { Shell } from "@/components/shell";
import { db } from "@/db/client";
import { listIdeas } from "@/server/ideas";
import { isWorking } from "@/server/one-at-a-time";
import { getProfile, surveyDone } from "@/server/profiles";
import { listReels } from "@/server/scripts";
import { requireUser } from "@/server/session";
import { addOwn, decide, remove, suggest } from "./actions";

export const metadata: Metadata = { title: "Ideas" };

const working = "Working on it. Writing the script can take a minute.";

export default async function IdeasPage() {
  const user = await requireUser();
  if (!surveyDone(await getProfile(db(), user.id))) redirect("/profile");
  const [undecided, saved, reels] = await Promise.all([
    listIdeas(db(), user.id, "pending"),
    listIdeas(db(), user.id, "accepted"),
    listReels(db(), user.id),
  ]);
  const saves = saved.map((idea) => ({
    idea,
    reel: reels.find((reel) => reel.ideaId === idea.id),
  }));

  const colours = covers(undecided.map((idea) => idea.id));

  return (
    <Shell title="Pick an idea" working={isWorking(user)}>
      <section aria-labelledby="new-ideas" className="stack">
        <h2 id="new-ideas">New ideas</h2>
        {undecided.length > 0 && (
          <ul className="posters">
            {undecided.map((idea, i) => (
              <li key={idea.id} className={`poster ${colours[i]}`}>
                <h3>{idea.hook}</h3>
                {idea.about && <p>{idea.about}</p>}
                <p className="muted">{idea.fit}</p>
                <ActionForm action={decide} pending={working}>
                  <input type="hidden" name="idea" value={idea.id} />
                  <label>
                    Why? (optional)
                    {/* Not an input, where Enter would press the first button. */}
                    <textarea name="reason" rows={1} maxLength={1000} />
                  </label>
                  <div className="row">
                    <button className="button" name="decision" value="film">
                      Film this
                    </button>
                    <button className="button quiet" name="decision" value="accepted">
                      Save
                    </button>
                    <button className="button quiet" name="decision" value="rejected">
                      Reject
                    </button>
                  </div>
                </ActionForm>
              </li>
            ))}
          </ul>
        )}
        <ActionForm action={suggest} pending="Thinking of ideas. This can take a minute.">
          <button className="button">
            {undecided.length || saved.length ? "Show five more" : "Show five ideas"}
          </button>
        </ActionForm>
      </section>

      <section aria-labelledby="own-idea" className="stack">
        <h2 id="own-idea">Your own idea</h2>
        <ActionForm action={addOwn} className="card stack" pending={working}>
          <label>
            What&apos;s the reel about?
            <SavedText name="hook" rows={2} required maxLength={1000} saved="" />
          </label>
          <div className="row">
            <button className="button" name="next" value="film">
              Film this
            </button>
            <button className="button quiet">Save idea</button>
          </div>
        </ActionForm>
      </section>

      <section aria-labelledby="saved-ideas" className="stack">
        <h2 id="saved-ideas">Saved ideas</h2>
        {saved.length ? (
          <ul className="rows card">
            {saves.map(({ idea, reel }) => (
              <li key={idea.id}>
                <div>
                  {idea.hook}
                  <details>
                    <summary aria-label={`Delete ${idea.hook}`}>Delete</summary>
                    <p>
                      The app forgets this idea, so it may suggest a similar one again.
                      {reel && " The reel stays."}
                    </p>
                    <ActionForm action={remove} pending="Deleting">
                      <input type="hidden" name="idea" value={idea.id} />
                      <button className="button danger">Delete idea</button>
                    </ActionForm>
                  </details>
                </div>
                {/* Filming it again would write, and pay for, a second script. */}
                {reel ? (
                  <Link href={stepPath(reel.id, reel.step)}>Open reel</Link>
                ) : (
                  <ActionForm action={decide} pending={working}>
                    <input type="hidden" name="idea" value={idea.id} />
                    <button className="button quiet" name="decision" value="film">
                      Film this
                    </button>
                  </ActionForm>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">Ideas you save, film or type are kept here.</p>
        )}
      </section>
    </Shell>
  );
}
