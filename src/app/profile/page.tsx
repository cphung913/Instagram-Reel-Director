import type { Metadata } from "next";
import { ActionForm, SavedText } from "@/components/action-form";
import { Shell } from "@/components/shell";
import { db } from "@/db/client";
import { isWorking } from "@/server/one-at-a-time";
import { getPastReels, getProfile, surveyDone } from "@/server/profiles";
import { requireUser } from "@/server/session";
import { MAX_ANSWER, MAX_TASTE, SURVEY } from "@/survey";
import { readReels, removeAccount, save } from "./actions";

export const metadata: Metadata = { title: "Profile" };

const number = new Intl.NumberFormat("en-US");

export default async function ProfilePage() {
  const user = await requireUser();
  const [profile, reels] = await Promise.all([
    getProfile(db(), user.id),
    getPastReels(db(), user.id),
  ]);

  const done = surveyDone(profile);

  return (
    <Shell
      title={done ? "Your profile" : "Tell us what to base ideas on"}
      working={isWorking(user)}
    >
      <div className="me">
        <span className="avatar" aria-hidden="true">
          {user.username[0]}
        </span>
        <p>
          <strong>@{user.username}</strong>
          <br />
          <span className="muted">Ideas and scripts are based on this profile.</span>
        </p>
      </div>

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
            Haven&apos;t posted any? Skip this. Your answers below are enough. If you have, the app
            can read your 20 most recent reels
            {profile.confirmed
              ? " and base ideas on them too."
              : " and draft a few of the answers for you to check."}
          </p>
        )}
        <ActionForm action={readReels} pending="Reading your reels. This can take a minute.">
          <button className="button quiet">{reels.length ? "Read again" : "Read my reels"}</button>
        </ActionForm>
      </section>

      <ActionForm action={save} className="card stack" pending="Saving" keep={`profile-${user.id}`}>
        {SURVEY.map(({ title, questions }) => (
          <section key={title} className="stack" aria-label={title}>
            <h2>{title}</h2>
            {questions.map(({ name, label, hint, atLeast }) => (
              <label key={name}>
                {label}
                <span className="muted">{hint}</span>
                <SavedText
                  name={name}
                  rows={2}
                  required={atLeast > 0}
                  maxLength={MAX_ANSWER}
                  saved={profile[name]}
                />
              </label>
            ))}
          </section>
        ))}
        {done && (
          <label>
            Your taste so far
            <SavedText
              name="tasteSummary"
              rows={4}
              maxLength={MAX_TASTE}
              saved={profile.tasteSummary}
            />
            <input type="hidden" name="tasteShown" value={profile.tasteSummary} />
            <span className="muted">
              {profile.tasteEdited
                ? "In your words. Clear it to let the app write it again."
                : "Written from the ideas you accept and reject. If you edit it, your version stays."}
            </span>
          </label>
        )}
        <button className="button" name="next" value={done ? "stay" : "ideas"}>
          {done ? "Save" : "Save and see ideas"}
        </button>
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
