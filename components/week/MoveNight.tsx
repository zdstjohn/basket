"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft } from "lucide-react";
import { useSayWeek } from "@/components/week/WeekScope";
import { Button, IconButton } from "@/components/ui/Button";
import { RadioRows } from "@/components/ui/RadioRows";
import { ErrorBanner } from "@/components/ui/states";
import type { MoveChoice } from "@/lib/domain/leftovers";
import type { Day } from "@/lib/domain/weeks";
import { dayName } from "@/lib/week/format";
import { moveSub } from "@/lib/week/leftover-copy";

/** Which night a dinner moves to. Content for the dinner's own page, so only one modal is ever open. */
export function MoveNight({
  mealName,
  day,
  choices,
  takenNames,
  busy,
  error,
  onMove,
  onBack,
}: {
  mealName: string;
  day: Day;
  choices: MoveChoice[];
  takenNames: Record<string, string>;
  busy: boolean;
  error: string | null;
  onMove: (day: Day) => void;
  onBack: () => void;
}) {
  const sayWeek = useSayWeek();
  const [picked, setPicked] = useState<Day | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const free = choices.filter((c) => c.why === null);
  // The night picked may have been taken on the other phone since: then nothing is chosen.
  const target = picked && free.some((c) => c.day === picked) ? picked : null;
  return (
    <div data-testid="move-night" className="flex flex-col gap-4 pb-6">
      <div className="flex items-start gap-1 pl-2 pr-4">
        <IconButton icon={ChevronLeft} label="Back" onClick={onBack} />
        <div className="min-w-0 flex-1 pt-2">
          <h2 ref={heading} tabIndex={-1} className="break-words font-display text-title text-ink outline-none">
            Move to another night
          </h2>
          <p className="mt-1 break-words text-small text-ink-soft">
            {mealName}, now on {dayName(day)}.
          </p>
        </div>
      </div>
      <div className="flex flex-col gap-3 px-4">
        {free.length === 0 && <p className="text-body text-ink">{sayWeek("No open nights left this week.")} Take a dinner off first to make room.</p>}
        {choices.length > 0 && (
          <RadioRows<Day | "">
            label="Move to"
            name="move-night"
            options={choices.map((c) => ({
              value: c.day,
              label: dayName(c.day),
              detail: moveSub(c, c.takenMealId ? (takenNames[c.takenMealId] ?? null) : null),
              disabled: c.why !== null,
            }))}
            value={target ?? ""}
            onChange={(v) => v && setPicked(v)}
          />
        )}
        {error && <ErrorBanner message={error} />}
        {free.length > 0 && (
          <Button variant="main" busy={busy} busyLabel="Moving…" disabled={target === null} onClick={() => target && onMove(target)}>
            {target ? `Move to ${dayName(target)}` : "Pick a night"}
          </Button>
        )}
      </div>
    </div>
  );
}
