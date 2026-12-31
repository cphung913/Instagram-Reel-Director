import { redirect } from "next/navigation";
import { InstagramSignIn } from "@/components/instagram-sign-in";
import { db } from "@/db/client";
import { env, missingSignInSettings } from "@/env";
import { listReels } from "@/server/scripts";
import { currentUser } from "@/server/session";

const problems: Record<string, string> = {
  cancelled: "Instagram sign-in was cancelled. You can try again whenever you like.",
  expired: "That sign-in link had expired. Please try again.",
  none: "Instagram didn't share an account with us. Please try again and pick your business or creator account.",
  several: "More than one Instagram account was shared. Please try again and share only one.",
  failed: "Instagram didn't let us finish signing you in. Please try again in a minute.",
};

export default async function Home({ searchParams }: PageProps<"/">) {
  const user = await currentUser();
  if (user) {
    const reels = await listReels(db(), user.id);
    redirect(reels.some((reel) => !reel.finished) ? "/reels" : "/ideas");
  }

  const { problem, account } = await searchParams;
  const accountId = typeof account === "string" && /^\d{1,30}$/.test(account) ? account : null;
  const message =
    problem === "private"
      ? `This version is private, so that account can't sign in.${
          accountId ? ` If it should be able to, its Instagram account ID is ${accountId}.` : ""
        }`
      : typeof problem === "string" && Object.hasOwn(problems, problem) && problems[problem];

  const missing = missingSignInSettings(env());
  return (
    <main className="welcome">
      <h1>Reel Director</h1>
      <p>From a reel idea to a finished vertical video, one take at a time.</p>
      {message && (
        <p className="notice" role="alert">
          {message}
        </p>
      )}
      {missing.length ? (
        <p className="notice" role="alert">
          Instagram sign-in isn&apos;t set up on this copy. Add {missing.join(", ")} to .env and
          restart. The steps are in docs/instagram.md.
        </p>
      ) : (
        <>
          <InstagramSignIn />
          <p className="muted">
            {env().FAKE_SERVICES
              ? "Demo mode: this signs in to a practice account, not your Instagram."
              : "Meta's sign-in opens. Choose Instagram there. Needs a public business or creator account."}
          </p>
        </>
      )}
    </main>
  );
}
