import type { Metadata } from "next";
import { ActionForm } from "@/components/action-form";
import { Shell } from "@/components/shell";
import { db } from "@/db/client";
import { getPastReels, getProfile } from "@/server/profiles";
import { requireUser } from "@/server/session";
import { readReels, removeAccount, save } from "./actions";

export const metadata: Metadata = { title: "Profile" };

const number = new Intl.NumberFormat("en-US");

export default async function ProfilePage() {
  const user = await requireUser();
  const [profile, reels] = await Promise.all([
    getProfile(db(), user.id),
    getPastReels(db(), user.id),
  ]);

  return (
    <Shell title={profile.confirmed ? "Your profile" : "What are your reels about?"}>
      <p className="lead">
        Ideas and scripts are based on this. Signed in as <strong>@{user.username}</strong>.
      </p>

      <section className="card">
        <h2>Past reels</h2>
        {reels.length ? (
          <ul className="rows">
            {reels.map((reel) => (
              <li key={reel.id}>
                <span>
                  {reel.caption ?? `Reel from ${reel.postedAt.toISOString().slice(0, 10)}`}
                </span>
                <span className="figure">
                  {reel.results.views === undefined
                    ? "No results shared"
                    : `${number.format(reel.results.views)} views`}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">
            The app can read your 20 most recent reels and draft the answers below for you to check.
          </p>
        )}
        <ActionForm action={readReels} pending="Reading your reels. This can take a minute.">
          <button className="button quiet">{reels.length ? "Read again" : "Read my reels"}</button>
        </ActionForm>
      </section>

      <ActionForm action={save} className="card">
        {/* A new key after each change shows freshly drafted text. */}
        <div key={profile.updatedAt.getTime()} className="stack">
          <label>
            Topics
            <textarea
              name="topics"
              rows={2}
              required
              maxLength={1000}
              defaultValue={profile.topics}
            />
          </label>
          <label>
            Who they&apos;re for
            <textarea
              name="audience"
              rows={2}
              required
              maxLength={1000}
              defaultValue={profile.audience}
            />
          </label>
          <label>
            Your style
            <textarea
              name="style"
              rows={2}
              required
              maxLength={1000}
              defaultValue={profile.style}
            />
          </label>
          {profile.confirmed ? (
            <label>
              Your taste so far
              <textarea
                name="tasteSummary"
                rows={4}
                maxLength={2000}
                defaultValue={profile.tasteSummary}
              />
              <span className="muted">
                {profile.tasteEdited
                  ? "In your words. Clear it to let the app write it again."
                  : "Written from the ideas you accept and reject. If you edit it, your version stays."}
              </span>
            </label>
          ) : (
            <input type="hidden" name="next" value="ideas" />
          )}
          <button className="button">{profile.confirmed ? "Save" : "Save and see ideas"}</button>
        </div>
      </ActionForm>

      <section className="stack">
        <form action="/api/auth/sign-out" method="post">
          <button className="button quiet">Sign out</button>
        </form>
        <details>
          <summary>Delete account</summary>
          <p>
            This deletes your profile, ideas, reels, clips and Instagram access from this app. It
            can&apos;t be undone.
          </p>
          <ActionForm action={removeAccount} pending="Deleting">
            <button className="button danger">Delete everything</button>
          </ActionForm>
        </details>
      </section>
    </Shell>
  );
}
