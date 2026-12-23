"use client";

import { useState, type ReactElement } from "react";
import { Button } from "@/components/ui/Button";
import { textAction } from "@/lib/ui";
import { unlockSound } from "@/lib/cook/ring";
import { clock, durationWords, isDone, secondsLeft, timerName, type FoundTime } from "@/lib/cook/timers";
import type { Timers } from "./useTimers";

export const TIMERS_FULL = "Six timers are already running.";
export const TIMERS_RING_WHILE_OPEN = "Timers ring while this screen is open, on any step.";

/** One time found in a step: "Simmer, 8 minutes" with Start timer, then a row with what is left and a Stop. */
export function TimerButton({
  mealId,
  mealName,
  step,
  index,
  found,
  timers,
}: {
  mealId: string;
  mealName: string;
  step: string;
  index: number;
  found: FoundTime;
  timers: Timers;
}): ReactElement {
  const [full, setFull] = useState(false);
  const id = `${mealId}:step-${index}-${found.at}`;
  const name = timerName(step, found.at, index);
  const running = timers.timers.find((t) => t.id === id);

  if (running) {
    const finished = isDone(running, timers.now);
    return (
      <div className="flex items-center justify-between gap-3 rounded-md bg-surface px-4 py-3 text-ink">
        <div className="min-w-0">
          <p className="break-words text-small text-ink-soft">{finished ? `${name} done` : `${name} timer`}</p>
          <p className="font-display text-clock tabular-nums">
            <span className="sr-only">{finished ? "" : `${name} `}</span>
            {finished ? "0:00" : clock(secondsLeft(running, timers.now))}
            <span className="sr-only">{finished ? "" : " left"}</span>
          </p>
        </div>
        <Button variant="ghost" className="w-24 shrink-0" aria-label={`Stop ${name} timer`} onClick={() => timers.stop(id)}>
          Stop
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 break-words text-body text-ink">{name}, {durationWords(found.seconds)}</p>
        <button
          type="button"
          className={`${textAction} shrink-0`}
          onClick={() => {
            unlockSound();
            setFull(timers.start({ id, mealId, mealName, name, stepIndex: index, seconds: found.seconds }) === "full");
          }}
        >
          <span>
            Start <span className="sr-only">{found.label} </span>timer
          </span>
        </button>
      </div>
      {full && (
        <p role="alert" className="text-small text-ink">
          {TIMERS_FULL}
        </p>
      )}
    </div>
  );
}
