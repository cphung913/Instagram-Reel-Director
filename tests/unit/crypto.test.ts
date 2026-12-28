import { expect, test } from "vitest";
import { decrypt, encrypt } from "@/server/crypto";

const secret = "s".repeat(32);

test("round trips, and never seals the same way twice", () => {
  const sealed = encrypt("tökén", secret);
  expect(decrypt(sealed, secret)).toBe("tökén");
  expect(encrypt("tökén", secret)).not.toBe(sealed);
});

test("refuses a wrong key, a changed value and nonsense", () => {
  const sealed = encrypt("token", secret);
  expect(() => decrypt(sealed, "x".repeat(32))).toThrow();
  const [version, iv, tag] = sealed.split(".");
  expect(() => decrypt([version, iv, tag, "AAAAAAA"].join("."), secret)).toThrow();
  expect(() => decrypt("nonsense", secret)).toThrow("Unreadable");
});
