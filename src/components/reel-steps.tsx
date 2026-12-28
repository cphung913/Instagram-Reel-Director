import Link from "next/link";
import type { ReelStep } from "@/server/scripts";

const steps: { step: ReelStep; label: string }[] = [
  { step: "script", label: "Script" },
  { step: "film", label: "Film" },
  { step: "finish", label: "Finish" },
];

export const stepPath = (reelId: string, step: ReelStep) =>
  step === "script" ? `/reels/${reelId}` : `/reels/${reelId}/${step}`;

export function ReelSteps({ reelId, current }: { reelId: string; current: ReelStep }) {
  return (
    <nav aria-label="Steps" className="steps">
      {steps.map(({ step, label }) => (
        <Link
          key={step}
          href={stepPath(reelId, step)}
          aria-current={step === current ? "page" : undefined}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
