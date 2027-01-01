import { expect, test, vi } from "vitest";
import { UserError, userMessage } from "@/server/errors";
import { idFrom, text, wholeNumber } from "@/server/fields";

function form(name: string, value: string) {
  const data = new FormData();
  data.set(name, value);
  return data;
}

test("text is trimmed, limited, and keeps the line breaks that were typed", () => {
  expect(text(form("note", "  one\r\ntwo\0  "), "note")).toBe("one\ntwo");
  expect(text(new FormData(), "note")).toBe("");
  expect(() => text(form("note", "x".repeat(11)), "note", 10)).toThrow("under 10 characters");
});

test("text that is too long names its field", () => {
  const long = form("note", "x".repeat(11));
  expect(() => text(long, "note", 10, "Who are your reels for?")).toThrow(
    "Please keep “Who are your reels for?” under 10 characters.",
  );
});

test("only well-formed ids pass", () => {
  const id = crypto.randomUUID();
  expect(idFrom(form("idea", id), "idea")).toBe(id);
  expect(() => idFrom(form("idea", "1 or 1=1"), "idea")).toThrow("Bad idea");
});

test("only messages written for people are shown to them", () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  expect(userMessage(new UserError("Too long"))).toBe("Too long");
  expect(userMessage(new Error("db password wrong"))).toContain("went wrong on our side");
  expect(log).toHaveBeenCalledOnce();
});

test("seconds must be a whole number", () => {
  expect(wholeNumber(form("seconds", " 12 "), "seconds")).toBe(12);
  for (const bad of ["", "1.5", "ten"])
    expect(() => wholeNumber(form("seconds", bad), "seconds")).toThrow("whole number");
});
