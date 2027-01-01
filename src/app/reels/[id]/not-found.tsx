import Link from "next/link";
import { Shell } from "@/components/shell";

/** Says the same for a deleted reel and for someone else's. */
export default function ReelNotFound() {
  return (
    <Shell title="This reel isn't here">
      <p>It may have been deleted, or it belongs to another account.</p>
      <Link href="/reels" className="button">
        Go to your reels
      </Link>
    </Shell>
  );
}
