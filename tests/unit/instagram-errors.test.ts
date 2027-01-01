import { expect, test } from "vitest";
import { endedAtMeta } from "@/server/instagram/errors";

test("only pressing Cancel at Meta counts as cancelled", () => {
  const end = (query: string) => endedAtMeta(new URLSearchParams(query));
  expect(end("code=1&state=2")).toBeNull();
  expect(end("error=access_denied&error_reason=user_denied")).toEqual({ problem: "cancelled" });
  expect(end("error=access_denied")).toEqual({ problem: "cancelled" });
  expect(end("error_code=1349187&error_message=Invalid%0Aconfig")).toEqual({
    problem: "refused",
    log: "1349187 Invalid config",
  });
  expect(end("error=server_error&error_description=Oops")).toEqual({
    problem: "refused",
    log: "server_error Oops",
  });
});
