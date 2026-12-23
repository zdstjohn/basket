"use client";

import type { ReactElement } from "react";
import { clock, isDone, secondsLeft, type Timer } from "@/lib/cook/timers";
import type { Timers } from "./useTimers";

const PILL = "inline-flex min-h-11 items-center rounded-md bg-sunk px-3 py-2 text-small font-semibold text-ink no-underline bk-press";

/** One pill per timer, under the top bar. It scrolls with the page and wraps; it never scrolls sideways. */
export function TimerStrip({
  timers,
  mealId,
  stepCount,
  shownStep = null,
  onStep,
}: {
  timers: Timers;
  mealId: string;
  /** How many steps this recipe has, so a pill only jumps to a step that exists. */
  stepCount: number;
  /** The step on screen: it shows its own timers large, so they are left out here. */
  shownStep?: number | null;
  onStep: (index: number) => void;
}): ReactElement | null {
  const list = timers.timers.filter((t) => !(shownStep !== null && t.mealId === mealId && t.stepIndex === shownStep));
  if (list.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-2 bk-gutter pt-2 pb-2">
      {list.map((t) => (
        <li key={t.id} className="min-w-0">
          <Pill t={t} now={timers.now} mine={t.mealId === mealId} stepCount={stepCount} onStep={onStep} />
        </li>
      ))}
    </ul>
  );
}

function Pill({ t, now, mine, stepCount, onStep }: { t: Timer; now: number; mine: boolean; stepCount: number; onStep: (i: number) => void }): ReactElement {
  const finished = isDone(t, now);
  const label = mine ? t.name : `${t.name} · ${t.mealName}`;
  const text = finished ? `${label} done` : `${label} ${clock(secondsLeft(t, now))}`;
  const aria = finished ? `${label} timer, done` : `${label} timer, ${clock(secondsLeft(t, now))} left`;
  if (!mine) {
    return (
      <a href={`/cook?meal=${encodeURIComponent(t.mealId)}`} aria-label={aria} className={PILL}>
        {text}
      </a>
    );
  }
  const step = t.stepIndex;
  if (step === null || step >= stepCount) {
    return (
      <span role="group" aria-label={aria} className={PILL}>
        {text}
      </span>
    );
  }
  return (
    <button type="button" aria-label={aria} className={PILL} onClick={() => onStep(step)}>
      {text}
    </button>
  );
}
