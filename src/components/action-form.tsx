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

/** How often the surrounding form was saved, and whether something was typed in it since. */
const Form = createContext({ saves: 0, catchUps: 0, typed: false });

/** A form that keeps what was typed when something fails, and blocks double sends. */
export function ActionForm({ action, children, className, pending }: Props) {
  const [typed, setTyped] = useState(false);
  const [state, dispatch, busy] = useActionState(
    async (previous: FormState & { saves: number; catchUps: number }, form: FormData) => {
      try {
        const next = await action(previous, form);
        if (!next.error) setTyped(false);
        return {
          ...next,
          saves: previous.saves + (next.error ? 0 : 1),
          catchUps: previous.catchUps + (next.caughtUp ? 1 : 0),
        };
      } catch (error) {
        // What a browser throws when it can't reach the server. Redirects pass through.
        if (!(error instanceof TypeError)) throw error;
        return { ...previous, done: undefined, error: "The connection dropped. Please try again." };
      }
    },
    { saves: 0, catchUps: 0 },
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
      onInput={() => setTyped(true)}
      aria-busy={busy}
    >
      <fieldset disabled={busy}>
        <Form value={{ saves: state.saves, catchUps: state.catchUps, typed }}>{children}</Form>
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
  const { saves } = useContext(Form);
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

/**
 * The version of what is being edited. It stands still while there is unsaved typing, even
 * when the page refreshes, so the server can tell that the typing began from an older one.
 */
export function SavedVersion({ name, saved }: { name: string; saved: number }) {
  const { catchUps, typed } = useContext(Form);
  const [base, setBase] = useState({ version: saved, catchUps });
  if ((!typed && base.version !== saved) || base.catchUps !== catchUps)
    setBase({ version: saved, catchUps });
  return <input type="hidden" name={name} value={base.version} />;
}
