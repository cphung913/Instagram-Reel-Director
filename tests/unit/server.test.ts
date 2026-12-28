import { expect, test } from "vitest";
import { createAppServer } from "../../server.mjs";

test("an upload may take longer than Node's five minutes", () => {
  expect(createAppServer(() => {}).requestTimeout).toBeGreaterThanOrEqual(30 * 60 * 1000);
});
