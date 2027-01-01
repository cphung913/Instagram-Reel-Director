import { useState, useTransition } from "react";

let unanswered = 0;
/** Whether this tab still waits for an answer, maybe to a form on a page that was left. */
export const isWaiting = () => unanswered > 0;

/**
 * React's `useActionState`, but without keeping a transition open during the wait. React finishes
 * transitions that overlap together, and opening a page is one too, so a tap on a tab would do
 * nothing until the action has answered, which takes Gemini up to minutes.
 */
export function useAnswer<State, Sent>(
  /** Must call the server action before it waits for anything. */
  ask: (previous: State, sent: Sent) => Promise<State>,
  initial: State,
): [state: State, send: (sent: Sent) => void, busy: boolean] {
  const [state, setState] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<{ next: State }>();
  const [failure, setFailure] = useState<{ error: unknown }>();
  // Next.js puts what the action changed on the page in the transition that the call starts in.
  const [refreshing, startTransition] = useTransition();
  // While rendering, so that Next.js sees redirects and the error page sees the rest. Not before the
  // page has changed, or a redirect would show the old page once more with its fields empty.
  if (failure && !refreshing) throw failure.error;
  // Not before the page has changed too, or saved fields would show the old text in between.
  if (answer && !refreshing) {
    setAnswer(undefined);
    setState(answer.next);
    setBusy(false);
  }

  const wait = async (asked: Promise<State>) => {
    try {
      setAnswer({ next: await asked });
    } catch (error) {
      setFailure({ error });
    } finally {
      unanswered--;
    }
  };
  const send = (sent: Sent) => {
    setBusy(true);
    unanswered++;
    // In braces, because a transition that gets the promise would stay open until the answer.
    startTransition(() => {
      void wait(ask(state, sent));
    });
  };
  return [state, send, busy];
}
