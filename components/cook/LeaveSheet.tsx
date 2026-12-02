"use client";

import type { ReactElement } from "react";
import { Sheet } from "@/components/Sheet";
import { Button } from "@/components/ui/Button";
import { clock, isDone, secondsLeft } from "@/lib/cook/timers";
import type { Timers } from "./useTimers";

const RING_NOTE = "Timers only ring while this screen is open.";

/** Shown when she leaves with a timer on the phone: it will not ring from anywhere else. */
export function LeaveSheet({
  timers,
  onKeep,
  onLeave,
}: {
  timers: Timers;
  onKeep: () => void;
  /** Stops every timer, then leaves. */
  onLeave: () => void;
}): ReactElement {
  const list = timers.timers;
  const one = list.length === 1 ? list[0] : null;
  const body = one
    ? `${one.name} ${isDone(one, timers.now) ? "is done." : `has ${clock(secondsLeft(one, timers.now))} left.`} ${RING_NOTE}`
    : `${list.length} timers are still running. ${RING_NOTE}`;
  return (
    <Sheet label="A timer is still running" title="A timer is still running" onClose={onKeep}>
      <div className="flex flex-col gap-4 px-4 pb-6">
        <p className="text-body text-ink">{body}</p>
        <Button variant="main" onClick={onKeep}>
          Keep cooking
        </Button>
        <Button
          variant="danger"
          onClick={() => {
            timers.stopAll();
            onLeave();
          }}
        >
          {list.length === 1 ? "Leave and stop the timer" : "Leave and stop the timers"}
        </Button>
      </div>
    </Sheet>
  );
}
