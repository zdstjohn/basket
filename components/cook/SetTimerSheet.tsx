"use client";

import { useState, type ReactElement } from "react";
import { Sheet } from "@/components/Sheet";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { unlockSound } from "@/lib/cook/ring";
import { TIMERS_FULL } from "./TimerButton";
import type { Timers } from "./useTimers";

const PRESETS = [5, 10, 15, 20, 30, 45];
const MAX_MINUTES = 720;

/** A timer that is not in a step: pick a time or type the minutes, and say what it is for if she likes. */
export function SetTimerSheet({
  mealId,
  mealName,
  timers,
  onClose,
}: {
  mealId: string;
  mealName: string;
  timers: Timers;
  onClose: () => void;
}): ReactElement {
  const [preset, setPreset] = useState<number | null>(null);
  const [typed, setTyped] = useState("");
  const [label, setLabel] = useState("");
  const [full, setFull] = useState(false);

  const typedText = typed.trim();
  const typedOk = /^\d+$/.test(typedText) && Number(typedText) >= 1 && Number(typedText) <= MAX_MINUTES;
  const minutes = typedText !== "" ? (typedOk ? Number(typedText) : null) : preset;

  const start = () => {
    if (minutes === null) return;
    unlockSound();
    const name = label.trim() || `${minutes} min`;
    const made = timers.start({ id: `${mealId}:hand-${Date.now()}`, mealId, mealName, name, stepIndex: null, seconds: minutes * 60 });
    if (made === "full") setFull(true);
    else onClose();
  };

  return (
    <Sheet label="Set a timer" title="Set a timer" onClose={onClose}>
      <div className="flex flex-col gap-4 px-4 pb-6">
        <div className="flex flex-wrap gap-2">
          {PRESETS.map((n) => (
            <Button
              key={n}
              variant="ghost"
              aria-pressed={typedText === "" && preset === n}
              className={typedText === "" && preset === n ? "border-ink bg-sunk" : ""}
              onClick={() => {
                setPreset(n);
                setTyped("");
                setFull(false);
              }}
            >
              {n} min
            </Button>
          ))}
        </div>
        <TextField
          label="Or type the minutes"
          inputMode="numeric"
          value={typed}
          error={typedText !== "" && !typedOk ? "Whole minutes, from 1 to 720." : undefined}
          onChange={(e) => {
            setTyped(e.target.value);
            setPreset(null);
            setFull(false);
          }}
        />
        <TextField label="What’s it for? (optional)" maxLength={20} value={label} onChange={(e) => setLabel(e.target.value)} />
        <Button variant="main" disabled={minutes === null} onClick={start}>
          {minutes === null ? "Start timer" : `Start ${minutes} min timer`}
        </Button>
        {full && (
          <p role="alert" className="text-small text-ink">
            {TIMERS_FULL}
          </p>
        )}
      </div>
    </Sheet>
  );
}
