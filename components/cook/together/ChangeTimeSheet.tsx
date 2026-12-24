"use client";

import { useState, type ReactElement } from "react";
import { Sheet } from "@/components/Sheet";
import { Button } from "@/components/ui/Button";
import { SelectField } from "@/components/ui/Field";
import { hhmmAt } from "@/lib/cook/together";
import { clockWords } from "@/lib/domain/prep";

const HOURS_AHEAD = 8;

/** When tonight's dinner should be ready: as soon as it can be, or a quarter hour after that. */
export function ChangeTimeSheet({
  earliest,
  target,
  zone,
  onPick,
  onClose,
}: {
  /** The soonest everything can be ready. */
  earliest: number;
  target: number;
  zone: string;
  onPick: (minute: number) => void;
  onClose: () => void;
}): ReactElement {
  const [value, setValue] = useState(Math.max(earliest, target));
  const times = new Set([earliest, Math.max(earliest, target)]);
  for (let m = Math.ceil((earliest + 1) / 15) * 15; m <= earliest + HOURS_AHEAD * 60; m += 15) times.add(m);
  return (
    <Sheet label="Change time" title="When is dinner?" onClose={onClose}>
      <div className="flex flex-col gap-4 px-4 pb-6">
        <SelectField label="Everything ready at" value={String(value)} onChange={(e) => setValue(Number(e.target.value))}>
          {[...times]
            .sort((a, b) => a - b)
            .map((m) => (
              <option key={m} value={m}>
                {clockWords(hhmmAt(m, zone))}
                {m === earliest ? ", as soon as it can be" : ""}
              </option>
            ))}
        </SelectField>
        <p className="text-small text-ink-soft">This is for tonight only. Your usual dinner time stays the same.</p>
        <Button variant="main" onClick={() => onPick(value)}>
          Use this time
        </Button>
      </div>
    </Sheet>
  );
}
