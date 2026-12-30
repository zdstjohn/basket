"use client";

import { useState, type ReactElement } from "react";
import { Button } from "@/components/ui/Button";
import { textAction } from "@/lib/ui";
import { unlockSound } from "@/lib/cook/ring";
import { clock, durationWords, isDone, secondsLeft, timerName, type FoundTime } from "@/lib/cook/timers";
import type { Timers } from "./useTimers";

export const TIMERS_FULL = "Six timers are already running.";
export const TIMERS_RING_WHILE_OPEN = "Timers ring while this screen is open, on any step.";

/**
 * What is in the pot, behind the time: it simmers lower as the minutes go, and boils over when they are up. One small
 * strip that slides sideways, and a level that moves once a second; both on the compositor.
 */
function Pot({ left, done }: { left: number; done: boolean }): ReactElement {
  return (
    <span aria-hidden="true" data-testid="pot" data-done={done ? "" : undefined} className="bk-pot">
      <span className="bk-pot-level" style={{ transform: `translateY(${Math.round((1 - left) * 1000) / 10}%)` }}>
        <span className="bk-pot-wave" />
      </span>
      <span className="bk-pot-over" />
    </span>
  );
}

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
    const left = finished ? 0 : secondsLeft(running, timers.now);
    return (
      <div className={`relative flex items-center justify-between gap-3 overflow-hidden rounded-md bg-surface px-4 py-3 ${finished ? "text-on-accent" : "text-ink"}`}>
        <Pot left={Math.min(1, left / found.seconds)} done={finished} />
        <div className="relative min-w-0">
          <p className={`break-words text-small ${finished ? "" : "text-ink-soft"}`}>{finished ? `${name} done` : `${name} timer`}</p>
          <p className="font-display text-clock tabular-nums">
            <span className="sr-only">{finished ? "" : `${name} `}</span>
            {finished ? "0:00" : clock(left)}
            <span className="sr-only">{finished ? "" : " left"}</span>
          </p>
        </div>
        <Button variant="ghost" className={`relative w-24 shrink-0 ${finished ? "text-on-accent! ring-on-accent!" : ""}`} aria-label={`Stop ${name} timer`} onClick={() => timers.stop(id)}>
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
