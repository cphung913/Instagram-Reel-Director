import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ActionForm, SavedText } from "@/components/action-form";
import { Shell } from "@/components/shell";
import { db } from "@/db/client";
import { listIdeas } from "@/server/ideas";
import { getProfile } from "@/server/profiles";
import { requireUser } from "@/server/session";
import { addOwn, decide, suggest } from "./actions";

export const metadata: Metadata = { title: "Ideas" };

export default async function IdeasPage() {
  const user = await requireUser();
  if (!(await getProfile(db(), user.id)).confirmed) redirect("/profile");
  const [undecided, saved] = await Promise.all([
    listIdeas(db(), user.id, "pending"),
    listIdeas(db(), user.id, "accepted"),
  ]);

  return (
    <Shell title="Pick an idea">
      <section aria-labelledby="new-ideas" className="stack">
        <h2 id="new-ideas">New ideas</h2>
        {undecided.length > 0 && (
          <ul className="ideas">
            {undecided.map((idea) => (
              <li key={idea.id} className="card stack">
                <h3>{idea.hook}</h3>
                <p className="muted">{idea.fit}</p>
                <ActionForm action={decide} className="decide" pending="Saving">
                  <input type="hidden" name="idea" value={idea.id} />
                  <label>
                    Why? (optional)
                    {/* Not an input, where Enter would press Accept. */}
                    <textarea name="reason" rows={1} maxLength={1000} />
                  </label>
                  <div className="row">
                    <button className="button" name="decision" value="accepted">
                      Accept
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
        <ActionForm action={addOwn} className="card stack" pending="Saving">
          <label>
            What&apos;s the reel about?
            <SavedText name="hook" rows={2} required maxLength={1000} saved="" />
          </label>
          <button className="button quiet">Save idea</button>
        </ActionForm>
      </section>

      <section aria-labelledby="saved-ideas" className="stack">
        <h2 id="saved-ideas">Saved ideas</h2>
        {saved.length ? (
          <ul className="rows card">
            {saved.map((idea) => (
              <li key={idea.id}>{idea.hook}</li>
            ))}
          </ul>
        ) : (
          <p className="muted">Ideas you accept or type are kept here.</p>
        )}
      </section>
    </Shell>
  );
}
