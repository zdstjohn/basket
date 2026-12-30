"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { useState } from "react";
import { useSayWeek } from "@/components/week/WeekScope";
import { Sheet } from "@/components/Sheet";
import { Button } from "@/components/ui/Button";
import { Segmented } from "@/components/ui/Segmented";
import { setDayOff } from "@/lib/db/queries/basics";
import type { Database } from "@/lib/db/types";
import type { Day } from "@/lib/domain/weeks";
import { OFFLINE, SAVE_FAILED, SCHOOL_TITLE, schoolSub, schoolSummary } from "@/lib/week/basics-copy";
import { dayName } from "@/lib/week/format";

type Sb = SupabaseClient<Database>;
type Choice = "school" | "off";
const CHOICES: { id: Choice; label: string }[] = [
  { id: "school", label: "School" },
  { id: "off", label: "No school" },
];

/** Marks this week's days with no school. A tap saves at once; a day off belongs to the week and to every child. */
export function SchoolDaysSheet({
  sb,
  weekId,
  weekStart,
  weekDays,
  schoolDays,
  daysOff,
  countFor,
  usual,
  offline,
  onClose,
  onChanged,
}: {
  sb: Sb;
  weekId: string;
  weekStart: string;
  weekDays: Day[];
  schoolDays: Day[];
  daysOff: Day[];
  countFor: (daysOff: Day[]) => number;
  usual: number;
  offline: boolean;
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const sayWeek = useSayWeek();
  // What the family just tapped, per day, until the week reloads with it.
  const [shown, setShown] = useState<Partial<Record<Day, boolean>>>({});
  const [pending, setPending] = useState<ReadonlySet<Day>>(new Set());
  const [failed, setFailed] = useState(false);

  const isOff = (d: Day): boolean => shown[d] ?? daysOff.includes(d);
  const effective = weekDays.filter(isOff);

  async function choose(day: Day, choice: Choice) {
    const off = choice === "off";
    if (pending.has(day) || offline || isOff(day) === off) return;
    setFailed(false);
    setPending((p) => new Set(p).add(day));
    setShown((s) => ({ ...s, [day]: off }));
    try {
      await setDayOff(sb, weekId, day, off);
      await onChanged();
    } catch {
      setFailed(true);
      await onChanged().catch(() => undefined);
    } finally {
      setShown((s) => {
        const { [day]: _gone, ...rest } = s;
        void _gone;
        return rest;
      });
      setPending((p) => {
        const next = new Set(p);
        next.delete(day);
        return next;
      });
    }
  }

  return (
    <Sheet label={sayWeek(SCHOOL_TITLE)} title={sayWeek(SCHOOL_TITLE)} onClose={onClose}>
      <div className="flex flex-col gap-3 px-4 pb-6">
        <p className="text-small text-ink-soft">{schoolSub(weekStart)}</p>

        {weekDays
          .filter((d) => schoolDays.includes(d))
          .map((d) => (
            <div key={d} className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="w-24 shrink-0 text-small font-semibold text-ink">{dayName(d)}</span>
              <div className="min-w-0 grow basis-40">
                <Segmented<Choice>
                  label={dayName(d)}
                  options={CHOICES}
                  value={isOff(d) ? "off" : "school"}
                  onChange={(c) => void choose(d, c)}
                  disabled={offline || pending.has(d)}
                />
              </div>
            </div>
          ))}

        {offline ? (
          <p aria-live="polite" className="text-small text-ink-soft">
            {OFFLINE}
          </p>
        ) : failed ? (
          <p role="alert" className="text-small font-semibold text-error">
            {SAVE_FAILED}
          </p>
        ) : (
          <p aria-live="polite" className="text-small text-ink-soft">
            {sayWeek(schoolSummary(countFor(effective), usual))}
          </p>
        )}

        <Button variant="main" onClick={onClose}>
          Done
        </Button>
      </div>
    </Sheet>
  );
}
