import Link from "next/link";
import { Shell } from "@/components/shell";
import { isWorking } from "@/server/one-at-a-time";
import { requireUser } from "@/server/session";

/** Says the same for a deleted reel and for someone else's. */
export default async function ReelNotFound() {
  const user = await requireUser();
  return (
    <Shell title="This reel isn't here" working={isWorking(user)}>
      <p>It may have been deleted, or it belongs to another account.</p>
      <Link href="/reels" className="button">
        Go to your reels
      </Link>
    </Shell>
  );
}
