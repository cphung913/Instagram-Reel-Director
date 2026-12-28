"use client";

import { startTransition, useActionState } from "react";
import type { FormState } from "@/server/form";

type Props = {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  children: React.ReactNode;
  className?: string;
  /** Shown while a slow action runs. */
  pending?: string;
};

/** A form that keeps what was typed when something fails, and blocks double sends. */
export function ActionForm({ action, children, className, pending }: Props) {
  const [state, dispatch, busy] = useActionState(action, {});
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
      <fieldset disabled={busy}>{children}</fieldset>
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
