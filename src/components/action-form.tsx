"use client";

import { createContext, startTransition, useActionState, useContext, useState } from "react";
import type { FormState } from "@/server/form";

type Props = {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  children: React.ReactNode;
  className?: string;
  /** Shown while a slow action runs. */
  pending?: string;
};

/** How often the surrounding form has been saved. */
const Saves = createContext(0);

/** A form that keeps what was typed when something fails, and blocks double sends. */
export function ActionForm({ action, children, className, pending }: Props) {
  const [state, dispatch, busy] = useActionState(
    async (previous: FormState & { saves: number }, form: FormData) => {
      try {
        const next = await action(previous, form);
        return { ...next, saves: previous.saves + (next.error ? 0 : 1) };
      } catch (error) {
        // What a browser throws when it can't reach the server. Redirects pass through.
        if (!(error instanceof TypeError)) throw error;
        return { error: "The connection dropped. Please try again.", saves: previous.saves };
      }
    },
    { saves: 0 },
  );
  return (
    <form
      className={className}
      onSubmit={(event) => {
        // Not `action={dispatch}`: React would clear the fields, even on failure.
        event.preventDefault();
        if (busy) return;
        const submitter = (event.nativeEvent as SubmitEvent).submitter;
        const form = new FormData(event.currentTarget, submitter);
        startTransition(() => dispatch(form));
      }}
      aria-busy={busy}
    >
      <fieldset disabled={busy}>
        <Saves value={state.saves}>{children}</Saves>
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
  const saves = useContext(Saves);
  const [field, setField] = useState({ text: saved, saved, saves });
  if (field.saved !== saved || field.saves !== saves) {
    const typed = field.text !== field.saved && field.saves === saves;
    setField({ text: typed ? field.text : saved, saved, saves });
  }
  return {
    value: field.text,
    onChange: (event: { target: { value: string } }) =>
      setField({ ...field, text: event.target.value }),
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
