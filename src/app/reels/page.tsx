import type { Metadata } from "next";
import Link from "next/link";
import { stepPath } from "@/components/reel-steps";
import { Shell } from "@/components/shell";
import { db } from "@/db/client";
import { listReels } from "@/server/scripts";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Reels" };

const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });

export default async function ReelsPage() {
  const user = await requireUser();
  const reels = await listReels(db(), user.id);

  return (
    <Shell title="Your reels">
      {reels.length ? (
        <ul className="rows card">
          {reels.map((reel) => (
            <li key={reel.id}>
              <Link href={stepPath(reel.id, reel.step)}>{reel.title}</Link>
              <span className="figure">{day.format(reel.updatedAt)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="lead">Nothing in progress. A reel starts from an idea.</p>
      )}
      <Link href="/ideas" className="button">
        Start a new reel
      </Link>
    </Shell>
  );
}
