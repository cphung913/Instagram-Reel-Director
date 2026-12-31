import type { Metadata } from "next";
import { FinishSignIn } from "@/components/instagram-sign-in";

export const metadata: Metadata = { title: "Back to Reel Director" };

/** Where the sign-in pop-up ends. The text only shows if the browser won't close the window. */
export default async function SignedIn({ searchParams }: PageProps<"/signed-in">) {
  const answer = Object.entries(await searchParams).filter(
    (entry): entry is [string, string] => typeof entry[1] === "string",
  );
  return (
    <main className="welcome">
      <FinishSignIn />
      <div className="welcome-text">
        <h1>Back to Reel Director</h1>
        <p>You can close this window, or carry on here.</p>
        <a className="button" href={`/?${new URLSearchParams(answer)}`}>
          Carry on here
        </a>
      </div>
    </main>
  );
}
