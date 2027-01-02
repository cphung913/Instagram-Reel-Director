import { expect, test } from "vitest";
import { withUpload, type Upload } from "@/components/uploads";

const upload = (partId: string, progress = 0): Upload => ({
  ...{ partId, progress },
  page: "/reels/1/film",
  name: partId,
});

test("progress doesn't move an upload in the list, and a new one comes last", () => {
  const both = withUpload([upload("one")], upload("two"));
  expect(both).toEqual([upload("one"), upload("two")]);
  expect(withUpload(both, upload("one", 0.5))).toEqual([upload("one", 0.5), upload("two")]);
});
