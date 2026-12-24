"use client";

import { useEffect, useMemo, useState, type ReactElement } from "react";
import { Sheet } from "@/components/Sheet";
import { Button } from "@/components/ui/Button";
import { RadioRows } from "@/components/ui/RadioRows";
import { ErrorBanner, Loading } from "@/components/ui/states";
import { createBrowserClient } from "@/lib/db/client";
import { addWeekMeals } from "@/lib/db/queries/plan";
import { findWeek, getOrCreateWeek, listWeekMeals } from "@/lib/db/queries/weeks";
import type { Household } from "@/lib/db/rows";
import { daysOfWeek, dinnerDate, todayIn, weekStartFor, type Day } from "@/lib/domain/weeks";
import { dayName } from "@/lib/week/format";

/** Which night this dinner goes on: the nights left this week, with the ones already taken shown but closed. */
export function NightSheet({ household, mealId, mealName, onAdded, onClose }: { household: Household; mealId: string; mealName: string; onAdded: (day: Day) => void; onClose: () => void }): ReactElement {
  const sb = useMemo(() => createBrowserClient(), []);
  const slot = household.slots[0] ?? "dinner";
  const [taken, setTaken] = useState<Set<string> | null>(null);
  const [picked, setPicked] = useState<Day | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [run, setRun] = useState(0);
  const [weekStart] = useState(() => weekStartFor(new Date(), household.week_start as Day, household.time_zone));
  const nights = daysOfWeek(household.week_start as Day).filter((d) => dinnerDate(weekStart, d) >= todayIn(household.time_zone));

  useEffect(() => {
    let alive = true;
    (async () => {
      const week = await findWeek(sb, household.id, weekStart);
      const rows = week ? await listWeekMeals(sb, week.id) : [];
      if (alive) setTaken(new Set(rows.filter((r) => r.slot === slot).map((r) => r.day)));
    })().catch(() => {
      if (alive) setError("We couldn’t open this week. Try again.");
    });
    return () => {
      alive = false;
    };
  }, [sb, household.id, weekStart, slot, run]);

  const again = () => {
    setError(null);
    setRun((n) => n + 1);
  };

  async function add() {
    if (!picked || busy) return;
    setBusy(true);
    setError(null);
    try {
      const week = await getOrCreateWeek(sb, household.id, weekStart);
      // Never over a dinner another phone just put there.
      const r = await addWeekMeals(sb, { householdId: household.id, weekId: week.id, slot, rows: [{ day: picked, mealId }] });
      if (r.skipped.includes(picked)) {
        setError(`${dayName(picked)} just got a dinner. Pick another night.`);
        setPicked(null);
        setRun((n) => n + 1);
        setBusy(false);
        return;
      }
      onAdded(picked);
    } catch {
      setError("We couldn’t add that. Try again.");
      setBusy(false);
    }
  }

  const open = taken ? nights.filter((d) => !taken.has(d)) : [];
  return (
    <Sheet label="Add to a night" title="Add to a night" onClose={onClose}>
      <div className="flex flex-col gap-3 px-4 pb-6">
        <p className="break-words text-small text-ink-soft">{mealName}, this week</p>
        {taken === null ? (
          !error && <Loading label="Opening this week" />
        ) : (
          <>
            {open.length === 0 && <p className="text-body text-ink">Every night left this week has a dinner. Take one off first to make room.</p>}
            <RadioRows<Day | "">
              label="Add to"
              name="add-night"
              options={nights.map((d) => ({ value: d, label: dayName(d), detail: taken.has(d) ? "Has a dinner" : undefined, disabled: taken.has(d) }))}
              value={picked && !taken.has(picked) ? picked : ""}
              onChange={(v) => v && setPicked(v)}
            />
          </>
        )}
        {error && <ErrorBanner message={error} actionLabel={taken === null ? "Try again" : undefined} onAction={taken === null ? again : undefined} />}
        {open.length > 0 && (
          <Button variant="main" disabled={!picked} busy={busy} busyLabel="Adding…" onClick={() => void add()}>
            {picked ? `Add to ${dayName(picked)}` : "Pick a night"}
          </Button>
        )}
      </div>
    </Sheet>
  );
}
