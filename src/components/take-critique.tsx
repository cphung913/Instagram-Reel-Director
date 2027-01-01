import type { Area, Critique, Note } from "@/server/critic/types";

const NAMES: Record<Area, string> = {
  hook: "Hook",
  script: "Words",
  delivery: "Delivery",
  energy: "Energy",
  pacing: "Pacing",
  framing: "Framing",
  lighting: "Lighting",
  background: "Background",
};

const VERDICTS: Record<Note["verdict"], string> = {
  redo: "Film again",
  improve: "Could be better",
  good: "Good",
  unclear: "Couldn't tell",
};
const ORDER = Object.keys(VERDICTS) as Note["verdict"][];

const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

/** What the AI made of a take, with what matters most first. */
export function TakeCritique({ critique, number }: { critique: Critique; number: number }) {
  const notes = [...critique.notes].sort(
    (a, b) => ORDER.indexOf(a.verdict) - ORDER.indexOf(b.verdict),
  );
  const again = notes.some((note) => note.verdict === "redo");
  const judged = notes.some((note) => note.verdict !== "unclear");
  return (
    <section className="critique" aria-label={`AI feedback on take ${number}`}>
      <div className="row">
        <h4>AI feedback</h4>
        {again && <span className="badge again">Worth another take</span>}
        {!again && judged && <span className="badge good">AI would keep this take</span>}
        {!judged && <span className="badge">AI couldn&apos;t judge this take</span>}
      </div>
      <p>{critique.summary}</p>
      <ul>
        {notes.map((note) => (
          <li key={note.area}>
            <strong>
              {NAMES[note.area]}: {VERDICTS[note.verdict]}
              {note.at !== null && ` (at ${clock(note.at)})`}
            </strong>
            <span>{note.seen}</span>
            {note.fix && <span>Try this: {note.fix}</span>}
            {!note.fix && (note.verdict === "redo" || note.verdict === "improve") && (
              <span>The AI didn&apos;t say how to change this.</span>
            )}
          </li>
        ))}
      </ul>
      {critique.heard && (
        <details>
          <summary>What the AI heard</summary>
          <p>{critique.heard}</p>
        </details>
      )}
      <p className="muted">This is an AI&apos;s opinion and can be wrong. The choice is yours.</p>
    </section>
  );
}
