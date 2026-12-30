"use client";

import { useState } from "react";
import { useSayWeek } from "@/components/week/WeekScope";
import { Sheet } from "@/components/Sheet";
import { Button } from "@/components/ui/Button";
import { Segmented } from "@/components/ui/Segmented";
import { ErrorBanner } from "@/components/ui/states";
import { useOffline } from "@/components/verdicts/useDinnerToAsk";
import { setBusyChoice } from "@/lib/db/queries/busy";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/db/types";
import { busyChoice, busySummary, withChoice, type BusyChoice } from "@/lib/domain/busy";
import type { Day } from "@/lib/domain/weeks";
import { dayName, dayShort } from "@/lib/week/format";

const CHOICES: { id: BusyChoice; label: string }[] = [
  { id: "no", label: "Not busy" },
  { id: "week", label: "This week" },
  { id: "every", label: "Every week" },
];

type Sb = SupabaseClient<Database>;
type Lists = { every: Day[]; thisWeek: Day[] };

export function BusyNightsSheet({
  sb,
  householdId,
  weekId,
  weekDays,
  busy,
  onClose,
  onChanged,
}: {
  sb: Sb;
  householdId: string;
  weekId: string;
  weekDays: Day[];
  busy: Lists;
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const offline = useOffline();
  const sayWeek = useSayWeek();
  const choices = CHOICES.map((c) => ({ ...c, label: sayWeek(c.label) }));
  // What the family just tapped, shown until the week reloads with it.
  const [shown, setShown] = useState<Lists | null>(null);
  const [pending, setPending] = useState<Day | null>(null);
  const [failed, setFailed] = useState(false);
  const lists = shown ?? busy;

  async function choose(day: Day, choice: BusyChoice) {
    if (pending || offline || busyChoice(day, lists.every, lists.thisWeek) === choice) return;
    setFailed(false);
    setPending(day);
    setShown(withChoice(lists.every, lists.thisWeek, day, choice));
    try {
      await setBusyChoice(sb, householdId, weekId, day, choice);
      await onChanged();
    } catch {
      setFailed(true);
      // Show what the database holds now (the other phone may have changed a night in between).
      await onChanged().catch(() => undefined);
    } finally {
      setShown(null);
      setPending(null);
    }
  }

  return (
    <Sheet label="Busy nights" title="Busy nights" onClose={onClose}>
      <div className="flex flex-col gap-3 px-4 pb-6">
        <p className="text-small text-ink-soft">Busy nights get quick dinners: 30 minutes or less, no-cook, slow cooker, or make-ahead.</p>

        {weekDays.map((d) => (
          <div key={d} className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="min-w-8 shrink-0 text-small font-semibold text-ink">
              {dayShort(d)}
            </span>
            <div className="min-w-0 grow basis-44">
              <Segmented<BusyChoice>
                label={dayName(d)}
                options={choices}
                value={busyChoice(d, lists.every, lists.thisWeek)}
                onChange={(choice) => void choose(d, choice)}
                // One write at a time: every night waits while one is saving (it reads both lists fresh first).
                disabled={offline || pending !== null}
              />
            </div>
          </div>
        ))}

        {offline ? (
          <p aria-live="polite" className="text-small text-ink-soft">
            {sayWeek("You’re offline. Connect to change this week.")}
          </p>
        ) : failed ? (
          <ErrorBanner message="That didn’t save. Try again." />
        ) : (
          <p aria-live="polite" className="text-small text-ink-soft">
            {sayWeek(busySummary(lists.every, lists.thisWeek, weekDays))}
          </p>
        )}

        <Button variant="main" onClick={onClose}>
          Done
        </Button>
      </div>
    </Sheet>
  );
}
