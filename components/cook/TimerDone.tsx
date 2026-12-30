"use client";

import type { ReactElement } from "react";
import { durationWords, moreLabel, type Timer } from "@/lib/cook/timers";

const ON_INK =
  "inline-flex min-h-11 items-center justify-center rounded-md border border-ground bg-transparent px-3 py-2 text-small font-semibold text-ground bk-press";

/** The oldest finished timer, in words, until Stop or more time. Sticks under the top bar. */
export function TimerDone({
  timer,
  mealId,
  onStop,
  onMore,
}: {
  timer: Timer;
  mealId: string;
  onStop: () => void;
  onMore: () => void;
}): ReactElement {
  const time = durationWords(timer.seconds);
  let from = time;
  if (timer.stepIndex !== null) {
    from = timer.mealId === mealId ? `From step ${timer.stepIndex + 1} · ${time}` : `From ${timer.mealName}, step ${timer.stepIndex + 1} · ${time}`;
  } else if (timer.mealId !== mealId) {
    from = `From ${timer.mealName} · ${time}`;
  }
  return (
    <div role="alert" className="flex flex-col gap-2 rounded-md bg-ink p-3 text-ground">
      <div className="flex flex-col">
        <p className="text-body font-bold">{timer.name} is done</p>
        <p className="text-small">{from}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={ON_INK} onClick={onStop}>
          Stop
        </button>
        <button type="button" className={ON_INK} onClick={onMore}>
          {moreLabel(timer)}
        </button>
      </div>
    </div>
  );
}
