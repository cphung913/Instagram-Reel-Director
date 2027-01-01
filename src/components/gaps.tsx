import { findGaps } from "@/gaps";
import type { PartText } from "@/server/writer/types";

const list = new Intl.ListFormat("en-US");

/** Says what is still missing from a part. `children` can lead to where it is filled in. */
export function Gaps({ part, children }: { part: PartText; children?: React.ReactNode }) {
  const gaps = findGaps([part.words, part.shot, part.framing]);
  return (
    gaps.length > 0 && (
      <p className="notice">
        Fill in {list.format(gaps)} before you film this part. {children}
      </p>
    )
  );
}
