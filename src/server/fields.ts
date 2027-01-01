import { UserError } from "./errors";

/**
 * A trimmed text field. Browsers send line breaks as CRLF, which is undone here.
 * The null character is dropped, because Postgres refuses it. `label` names the field in messages.
 */
export function text(form: FormData, name: string, max = 1000, label?: string): string {
  const value = form.get(name);
  const trimmed =
    typeof value === "string" ? value.replaceAll("\r\n", "\n").replaceAll("\0", "").trim() : "";
  if (trimmed.length > max)
    throw new UserError(`Please keep ${label ? `“${label}”` : "it"} under ${max} characters.`);
  return trimmed;
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const isId = (value: string) => UUID.test(value);

export function idFrom(form: FormData, name: string): string {
  const value = text(form, name);
  if (!isId(value)) throw new Error(`Bad ${name}`);
  return value;
}

export function wholeNumber(form: FormData, name: string): number {
  const value = Number(text(form, name) || NaN);
  if (!Number.isInteger(value)) throw new UserError("Please enter a whole number.");
  return value;
}
