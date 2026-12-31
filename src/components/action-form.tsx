"use client";

import { createContext, startTransition, useActionState, useContext, useState } from "react";
import type { FormState } from "@/server/form";
import { useReady } from "./use-ready";

type Props = {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  children: React.ReactNode;
  className?: string;
  /** Shown while a slow action runs. */
  pending?: string;
};

type Result = FormState & { saves: number; answers: number };

/** What fields need to know about the form around them. */
const Form = createContext<{
  result: Result;
  /** Whether a saved field was changed since the form was last saved. */
  typed: boolean;
  setTyped: (typed: boolean) => void;
}>({ result: { saves: 0, answers: 0 }, typed: false, setTyped: () => {} });

/** A form that keeps what was typed when something fails, and blocks double sends. */
export function ActionForm({ action, children, className, pending }: Props) {
  const ready = useReady();
  const [typed, setTyped] = useState(false);
  const [state, dispatch, busy] = useActionState(
    async (previous: Result, form: FormData) => {
      try {
        const next = await action(previous, form);
        if (!next.error) setTyped(false);
        return {
          ...next,
          saves: previous.saves + (next.error ? 0 : 1),
          answers: previous.answers + 1,
        };
      } catch (error) {
        // What a browser throws when it can't reach the server. Redirects pass through.
        if (!(error instanceof TypeError)) throw error;
        return { ...previous, done: undefined, error: "The connection dropped. Please try again." };
      }
    },
    { saves: 0, answers: 0 },
  );
  return (
    <form
      className={className}
      onSubmit={(event) => {
        // Not `action={dispatch}`: React would clear the fields, even on failure.
        event.preventDefault();
        if (busy) return;
        const submitter = event.nativeEvent.submitter;
        const form = new FormData(event.currentTarget, submitter);
        startTransition(() => dispatch(form));
      }}
      aria-busy={busy}
    >
      <fieldset disabled={busy || !ready}>
        <Form value={{ result: state, typed, setTyped }}>{children}</Form>
      </fieldset>
      <p className="form-status" role="status">
        {busy ? pending : state.done}
      </p>
      {state.error && !busy && (
        <p className="notice" role="alert">
          {state.error}
        </p>
      )}
    </form>
  );
}

/**
 * What a field shows: the saved text, following new versions of it, until the user types
 * something else. Saving the form makes it follow again.
 */
function useSaved(saved: string) {
  const { result, setTyped } = useContext(Form);
  const { saves } = result;
  const [field, setField] = useState({ text: saved, saved, saves });
  if (field.saved !== saved || field.saves !== saves) {
    const typed = field.text !== field.saved && field.saves === saves;
    setField({ text: typed ? field.text : saved, saved, saves });
  }
  return {
    value: field.text,
    onChange: (event: { target: { value: string } }) => {
      setTyped(true);
      setField({ ...field, text: event.target.value });
    },
  };
}

type Saved<Tag extends "input" | "textarea"> = { saved: string } & Omit<
  React.ComponentProps<Tag>,
  "value" | "defaultValue" | "onChange"
>;

export function SavedText({ saved, ...props }: Saved<"textarea">) {
  return <textarea {...props} {...useSaved(saved)} />;
}

export function SavedInput({ saved, ...props }: Saved<"input">) {
  return <input {...props} {...useSaved(saved)} />;
}

/**
 * The version that what is in the form builds on. While there is unsaved typing it stands still,
 * even when the page refreshes, so the server can tell that something newer was saved meanwhile.
 */
export function SavedVersion({ name, saved }: { name: string; saved: number }) {
  const { result, typed } = useContext(Form);
  const { answers, version } = result;
  const [base, setBase] = useState({ version: saved, answers });
  let current = typed ? base.version : saved;
  if (base.answers !== answers && version !== undefined)
    current = version === "newest" ? saved : version;
  if (base.version !== current || base.answers !== answers) setBase({ version: current, answers });
  return <input type="hidden" name={name} value={current} />;
}
