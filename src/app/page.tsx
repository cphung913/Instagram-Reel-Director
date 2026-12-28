import { currentUser } from "@/server/session";

const problems: Record<string, string> = {
  cancelled: "Instagram sign-in was cancelled. You can try again whenever you like.",
  expired: "That sign-in link had expired. Please try again.",
  failed: "Instagram didn't let us finish signing you in. Please try again in a minute.",
};

export default async function Home({ searchParams }: PageProps<"/">) {
  const user = await currentUser();
  if (user)
    return (
      <main className="welcome">
        <h1>Reel Director</h1>
        <p>
          Signed in as <strong>@{user.username}</strong>. Reel ideas are coming next.
        </p>
        <form action="/api/auth/sign-out" method="post">
          <button className="button quiet">Sign out</button>
        </form>
      </main>
    );

  const { problem, account } = await searchParams;
  const accountId = typeof account === "string" && /^\d{1,30}$/.test(account) ? account : null;
  const message =
    problem === "private"
      ? `This version is private, so that account can't sign in.${
          accountId ? ` If it should be able to, its Instagram account ID is ${accountId}.` : ""
        }`
      : typeof problem === "string" && Object.hasOwn(problems, problem) && problems[problem];

  return (
    <main className="welcome">
      <h1>Reel Director</h1>
      <p>From a reel idea to a finished vertical video, one take at a time.</p>
      {message && (
        <p className="notice" role="alert">
          {message}
        </p>
      )}
      {/* A plain link: the address answers with a redirect to Instagram. */}
      <a className="button" href="/api/auth/instagram">
        Continue with Instagram
      </a>
      <p className="muted">Needs a public business or creator account.</p>
    </main>
  );
}
