"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { FormState } from "@/server/form";
import {
  forgetUnsaved,
  keepUnsaved,
  markSending,
  readUnsaved,
  savers,
  useSending,
  type Unsaved,
} from "./unsaved";
import { useAnswer } from "./use-answer";
import { useReady } from "./use-ready";

type Props = {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  children: React.ReactNode;
  className?: string;
  /** Shown while a slow action runs. */
  pending?: string;
  /**
   * Names what this form edits, to keep unsaved typing in its saved fields under that name. The
   * typing is saved when a link leads away, so the action must also work without a pressed button.
   */
  keep?: string;
};

type Sent = { form: FormData; onAnswer?: (saved: boolean) => void };
type Result = FormState & { saves: number; answers: number };

/** What fields need to know about the form around them. */
const Form = createContext<{
  result: Result;
  /** Whether a saved field was changed since the form was last saved. */
  typed: boolean;
  /** Typing from an earlier visit that was never saved. */
  restored: Unsaved | null;
  /** Called with each change to a saved field. `null` means it is back to what is saved. */
  onType: (name: string | undefined, text: string | null) => void;
}>({ result: { saves: 0, answers: 0 }, typed: false, restored: null, onType: () => {} });

const nothing = null as Unsaved | null;

const onScreen = (element: Element) => {
  const { top, bottom } = element.getBoundingClientRect();
  return bottom > 0 && top < window.innerHeight;
};

/** A form that keeps what was typed when something fails, and blocks double sends. */
export function ActionForm({ action, children, className, pending, keep }: Props) {
  const ready = useReady();
  const router = useRouter();
  const [typed, setTyped] = useState(false);
  /** A save found something newer, and that wasn't replaced or looked at yet. */
  const [outdated, setOutdated] = useState(false);
  const [restored, setRestored] = useState<Unsaved | null>(null);
  const [looked, setLooked] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const messageRef = useRef<HTMLParagraphElement>(null);
  /** A link was tapped during a save, which outranks where the form would go next. */
  const leaving = useRef(false);
  const pressed = useRef<HTMLElement | null>(null);

  // True as well for someone who left during a save and came back to a new copy of this form. It
  // stays locked, because the answer decides whether what the tab holds still counts as unsaved.
  const sending = useSending(keep);

  // Not before the page's scripts run, because the server can't know what the tab holds.
  if (ready && !sending && !looked) {
    setLooked(true);
    const unsaved = keep ? readUnsaved(keep) : null;
    if (unsaved) {
      setRestored(unsaved);
      setTyped(true);
    }
  }

  const [answered, dispatch, waiting] = useAnswer(
    async (previous: Result, { form, onAnswer }: Sent) => {
      let saved = false;
      if (keep) markSending(keep, true);
      try {
        const next = await action(previous, form);
        saved = !next.error;
        if (saved) setTyped(false);
        if (next.version === "newest") setOutdated(true);
        // With a number, the typing was saved and only what came after it failed.
        if (saved || typeof next.version === "number") {
          if (keep) forgetUnsaved(keep);
          setRestored(null);
          setOutdated(false);
        }
        if (next.goTo && !leaving.current && formRef.current) router.push(next.goTo);
        return {
          ...next,
          saves: previous.saves + (next.error ? 0 : 1),
          answers: previous.answers + 1,
        };
      } catch (error) {
        // What a browser throws when it can't reach the server. Redirects pass through.
        if (!(error instanceof TypeError)) throw error;
        return { ...previous, done: undefined, error: "The connection dropped. Please try again." };
      } finally {
        if (keep) markSending(keep, false);
        onAnswer?.(saved);
      }
    },
    { saves: 0, answers: 0 },
  );
  const busy = waiting || sending;
  const [dropped, setDropped] = useState<{ times: number; after?: Result }>({ times: 0 });
  // Dropping the typing makes the fields follow the saved text again, as saving does.
  const state: Result = {
    ...(dropped.after === answered ? { answers: answered.answers } : answered),
    saves: answered.saves + dropped.times,
  };

  useEffect(() => {
    if (!keep) return;
    savers.set(keep, async () => {
      const form = formRef.current!;
      // Already being saved. If that fails, the typing is still kept.
      if (busy) {
        leaving.current = true;
        return true;
      }
      // Something newer is saved. Only pressing Save may replace it, never a link.
      if (outdated) return false;
      if (!form.reportValidity()) return false;
      pressed.current = null;
      return new Promise((onAnswer) => dispatch({ form: new FormData(form), onAnswer }));
    });
    return () => void savers.delete(keep);
  }, [keep, busy, outdated, dispatch]);

  // Someone who scrolled away during a long wait isn't pulled back.
  useEffect(() => {
    if (!pressed.current || onScreen(pressed.current))
      messageRef.current?.scrollIntoView({ block: "nearest" });
  }, [answered]);

  const onType = (name: string | undefined, text: string | null) => {
    setTyped(true);
    if (!keep || !name) return;
    const version = formRef.current!.querySelector<HTMLInputElement>("input[data-version]");
    keepUnsaved(keep, name, text, version?.value);
    if (!readUnsaved(keep)) setRestored(null);
  };

  const drop = () => {
    if (keep) forgetUnsaved(keep);
    setRestored(null);
    setTyped(false);
    setOutdated(false);
    setDropped({ times: dropped.times + 1, after: answered });
  };

  // With a number, the typing itself was saved.
  const unsavedError = keep && typed && state.error && typeof state.version !== "number";
  const answer = state.done ?? (restored && !state.error && "What you typed here isn't saved yet.");
  return (
    <form
      ref={formRef}
      className={className}
      onSubmit={(event) => {
        // Not `action={dispatch}`: React would clear the fields, even on failure.
        event.preventDefault();
        if (busy) return;
        const submitter = event.nativeEvent.submitter;
        pressed.current = submitter;
        const form = new FormData(event.currentTarget, submitter);
        dispatch({ form });
      }}
      onReset={(event) => {
        event.preventDefault();
        drop();
      }}
      aria-busy={busy}
    >
      <fieldset disabled={busy || !ready}>
        <Form value={{ result: state, typed, restored, onType }}>{children}</Form>
      </fieldset>
      <p ref={state.done ? messageRef : undefined} className="form-status" role="status">
        {busy ? pending : answer}
      </p>
      {state.error && !busy && (
        <p ref={messageRef} className="notice" role="alert">
          {state.error}
        </p>
      )}
      {(restored || outdated || unsavedError) && !busy && (
        <button type="reset" className="button quiet">
          Drop what I typed
        </button>
      )}
    </form>
  );
}

/**
 * What a field shows: the saved text, following new versions of it, until the user types
 * something else. Saving the form makes it follow again.
 */
function useSaved(saved: string, name: string | undefined) {
  const { result, restored, onType } = useContext(Form);
  const { saves } = result;
  // Starts without what is restored, so that the next lines put it in.
  const [field, setField] = useState({ text: saved, saved, saves, restored: nothing });
  if (field.saved !== saved || field.saves !== saves || field.restored !== restored) {
    const typed = field.text !== field.saved && field.saves === saves;
    const earlier = field.restored !== restored && name ? restored?.fields[name] : undefined;
    setField({ text: earlier ?? (typed ? field.text : saved), saved, saves, restored });
  }
  return {
    value: field.text,
    onChange: (event: { target: { value: string } }) => {
      const { value } = event.target;
      onType(name, value === saved ? null : value);
      setField({ ...field, text: value });
    },
  };
}

type Saved<Tag extends "input" | "textarea"> = { saved: string } & Omit<
  React.ComponentProps<Tag>,
  "value" | "defaultValue" | "onChange"
>;

export function SavedText({ saved, ...props }: Saved<"textarea">) {
  return <textarea {...props} {...useSaved(saved, props.name)} />;
}

export function SavedInput({ saved, ...props }: Saved<"input">) {
  return <input {...props} {...useSaved(saved, props.name)} />;
}

/**
 * The version that what is in the form builds on. While there is unsaved typing it stands still,
 * even when the page refreshes, so the server can tell that something newer was saved meanwhile.
 * For something new it is the ID to save it under, so that sending it again can't add it twice.
 */
export function SavedVersion({ name, saved }: { name: string; saved: number | string }) {
  const { result, typed, restored } = useContext(Form);
  const { answers, version } = result;
  const [base, setBase] = useState({ version: saved, answers, restored: nothing });
  let current = typed ? base.version : saved;
  if (restored && base.restored !== restored) current = restored.version ?? saved;
  if (base.answers !== answers && version !== undefined)
    current = version === "newest" ? saved : version;
  if (base.version !== current || base.answers !== answers || base.restored !== restored)
    setBase({ version: current, answers, restored });
  return <input type="hidden" name={name} value={current} data-version />;
}
