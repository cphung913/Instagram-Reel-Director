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
      <div className="welcome-text">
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
      </div>
      <Preview />
    </main>
  );
}

/** A drawing of a reel being made, for decoration. */
function Preview() {
  return (
    <div className="preview" aria-hidden="true">
      <svg viewBox="0 0 270 480" preserveAspectRatio="xMidYMax slice">
        <circle cx="205" cy="120" r="92" fill="#ffc46b" opacity=".55" />
        <path fill="#4b1578" d="M0 480V410c18-62 64-84 135-84s117 22 135 84v70Z" />
        <path fill="#c9735a" d="M108 270h54v62c-14 20-40 20-54 0Z" />
        <path
          fill="#2b0d45"
          d="M72 210c-8-66 24-98 66-98s72 30 62 96c-2 30-6 48-14 62H86c-8-16-12-34-14-60Z"
        />
        <path
          fill="#f0a07f"
          d="M90 196c26 0 52-10 66-30 6 16 14 24 26 30-2 56-20 90-46 90s-44-34-46-90Z"
        />
        <path
          fill="none"
          stroke="#2b0d45"
          strokeWidth="5"
          strokeLinecap="round"
          d="M108 214h12M150 214h12"
        />
        <path fill="#fff" d="M118 244h34c-3 14-10 19-17 19s-14-5-17-19Z" />
        <path fill="url(#shade)" d="M0 300h270v180H0Z" />
        <defs>
          <linearGradient id="shade" x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="#2b0d45" stopOpacity="0" />
            <stop offset=".55" stopColor="#2b0d45" stopOpacity=".9" />
          </linearGradient>
        </defs>
      </svg>
      <span className="preview-parts">
        <i />
        <i />
        <i />
      </span>
      <span className="preview-check">Basic checks passed</span>
      <span className="preview-line">Stop saving your best line for last.</span>
    </div>
  );
}
