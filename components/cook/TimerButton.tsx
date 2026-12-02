"use client";

import { useState, type ReactElement } from "react";
import { Timer as TimerIcon } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { unlockSound } from "@/lib/cook/ring";
import { clock, isDone, secondsLeft, timerName, type FoundTime } from "@/lib/cook/timers";
import type { Timers } from "./useTimers";

export const TIMERS_FULL = "Six timers are already running.";
export const TIMERS_RING_WHILE_OPEN = "Timers ring while this screen is open, on any step.";

/** One time found in a step: "Start 8 min timer", then a row with what is left and a Stop. */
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
      <div className="flex items-center gap-2 rounded-md bg-sunk py-1 pl-3 pr-1 text-body text-ink">
        <span className="min-w-0 flex-1 font-semibold">{finished ? `${name} done` : `${name} ${clock(secondsLeft(running, timers.now))} left`}</span>
        <Button variant="ghost" aria-label={`Stop ${name} timer`} onClick={() => timers.stop(id)}>
          Stop
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <Button
        variant="ghost"
        className="self-start"
        onClick={() => {
          unlockSound();
          setFull(timers.start({ id, mealId, mealName, name, stepIndex: index, seconds: found.seconds }) === "full");
        }}
      >
        <Icon icon={TimerIcon} size={18} />
        Start {found.label} timer
      </Button>
      {full && (
        <p role="alert" className="text-small text-ink">
          {TIMERS_FULL}
        </p>
      )}
    </div>
  );
}
