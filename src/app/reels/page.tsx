import type { Metadata } from "next";
import Link from "next/link";
import { covers } from "@/components/covers";
import { stepPath } from "@/components/reel-steps";
import { Shell } from "@/components/shell";
import { db } from "@/db/client";
import { isWorking } from "@/server/one-at-a-time";
import { listReels } from "@/server/scripts";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Reels" };

const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });

type Reels = Awaited<ReturnType<typeof listReels>>;

export default async function ReelsPage() {
  const user = await requireUser();
  const reels = await listReels(db(), user.id);
  const [unfinished, finished] = [false, true].map((done) =>
    reels.filter((reel) => reel.finished === done),
  ) as [Reels, Reels];

  return (
    <Shell title="Your reels" working={isWorking(user)}>
      {unfinished.length ? (
        <ReelList reels={unfinished} />
      ) : (
        <p className="lead">Nothing in progress. A reel starts from an idea.</p>
      )}
      <Link href="/ideas" className="button">
        Start a new reel
      </Link>
      {finished.length > 0 && (
        <section aria-labelledby="finished" className="stack">
          <h2 id="finished">Finished</h2>
          <ReelList reels={finished} />
        </section>
      )}
    </Shell>
  );
}

function ReelList({ reels }: { reels: Reels }) {
  const colours = covers(reels.map((reel) => reel.id));
  return (
    <ul className="tiles">
      {reels.map((reel, i) => (
        <li key={reel.id} className={`tile ${colours[i]}`}>
          <Link href={stepPath(reel.id, reel.step)}>{reel.title}</Link>
          <span className="figure">{day.format(reel.updatedAt)}</span>
        </li>
      ))}
    </ul>
  );
}
