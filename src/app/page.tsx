import { redirect } from "next/navigation";
import { InstagramSignIn } from "@/components/instagram-sign-in";
import { db } from "@/db/client";
import { env, missingSignInSettings } from "@/env";
import { listReels } from "@/server/scripts";
import { currentUser } from "@/server/session";

const problems: Record<string, string> = {
  secret:
    "Meta didn't accept this app's ID or secret. Check META_APP_ID and META_APP_SECRET in .env against App settings, Basic in the Meta app, then restart.",
  access:
    "Meta didn't accept the access it had just given. Please try again, and allow everything it asks for.",
  permission:
    "Meta didn't let this app see your Instagram account. Check that the login configuration in the Meta app has instagram_basic, then try again and allow everything it asks for.",
  limit: "Instagram is limiting how often this app can ask. Please wait an hour and try again.",
  busy: "Instagram didn't answer. Please try again in a minute.",
  refused:
    "Meta stopped the sign-in before it was finished. What it said is in the website's log. docs/instagram.md has the settings to check.",
  cancelled: "Instagram sign-in was cancelled. You can try again whenever you like.",
  expired: "That sign-in link had expired. Please try again.",
  none: "Instagram didn't share an account with us. Please try again and pick your business or creator account. It has to be in the business portfolio you choose.",
  several: "More than one Instagram account was shared. Please try again and share only one.",
  failed: "Signing in didn't work, and we don't know why. What went wrong is in the website's log.",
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
      : problem === "redirect"
        ? `Meta doesn't know the address to send you back to. In the Meta app's login configuration, save ${env().APP_URL}/api/auth/instagram/callback as the redirect URL, then try again.`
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
              Meta&apos;s sign-in opens. Choose Instagram there. Needs a public business or creator
              account.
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
