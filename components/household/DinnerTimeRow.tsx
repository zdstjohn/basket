"use client";

import { Disclosure } from "@/components/household/Disclosure";
import { useEffect, useMemo, useRef, useState } from "react";
import { quarters } from "@/components/household/RemindersSection";
import { SelectField } from "@/components/ui/Field";
import { ErrorBanner } from "@/components/ui/states";
import { useOffline } from "@/components/verdicts/useDinnerToAsk";
import { createBrowserClient } from "@/lib/db/client";
import { updateHousehold } from "@/lib/db/queries/household";
import type { Household } from "@/lib/db/rows";
import { clockWords, dinnerClock } from "@/lib/domain/prep";

const SAVE_FAILED = "That didn’t save. Try again.";

/**
 * When dinner is usually eaten, for everyone in the household. This week's "To do ahead" card counts back from it
 * whether or not reminders are on, so it lives here and not under Reminders. Saves at once.
 */
export function DinnerTimeRow({ household }: { household: Household }) {
  const sb = useMemo(() => createBrowserClient(), []);
  const offline = useOffline();
  const [dinner, setDinner] = useState(dinnerClock(household.dinner_time));
  const [failed, setFailed] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  async function change(value: string) {
    const before = dinner;
    setFailed(false);
    setDinner(value);
    try {
      await updateHousehold(sb, household.id, { dinner_time: value });
    } catch {
      if (alive.current) {
        setDinner(before);
        setFailed(true);
      }
    }
  }

  return (
    <Disclosure title="Dinner time" detail={`Usually at ${clockWords(dinner)}`}>
      <p className="text-small text-ink-soft">For everyone in the household. Things to do ahead count back from it.</p>
      <SelectField
        label="Dinner is usually at"
        hideLabel
        value={dinner}
        disabled={offline}
        onChange={(e) => void change(e.target.value)}
      >
        {quarters("16:00", "21:00", dinner).map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </SelectField>
      {failed && <ErrorBanner message={SAVE_FAILED} />}
    </Disclosure>
  );
}
