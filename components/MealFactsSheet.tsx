"use client";

import { useId, useState } from "react";
import { Sheet } from "@/components/Sheet";
import { Button } from "@/components/ui/Button";
import { Check } from "@/components/ui/Check";
import { TextField } from "@/components/ui/Field";
import { ErrorBanner } from "@/components/ui/states";
import { alsoSaved, changedFacts, cleanMinutes, METHOD_LABEL } from "@/lib/domain/method";
import type { CookMethod, MealFacts } from "@/lib/domain/types";
import { ghostButton } from "@/lib/ui";

/** The fields the household changed in the sheet; any left out are not written. */
export type FactsPatch = Partial<{ totalMinutes: number | null; method: CookMethod | null; makeAhead: boolean }>;

const METHODS = Object.entries(METHOD_LABEL) as [CookMethod, string][];
const chosenChip =
  "inline-flex min-h-[46px] items-center justify-center rounded-md border border-ink bg-ink px-3 py-2 text-body font-semibold text-ground bk-press";

/** Time and how it’s cooked: the parts of a meal's facts the household can set by hand. */
export function MealFactsSheet({
  mealName,
  facts,
  source,
  onSave,
  onClose,
}: {
  mealName: string;
  facts: MealFacts;
  source: string | null;
  onSave: (patch: FactsPatch) => Promise<void>;
  onClose: () => void;
}) {
  // What the sheet opened with: the fields are compared to this, not to a later `facts` (a backfill landing meanwhile).
  const [opened] = useState(facts);
  const [minutes, setMinutes] = useState(facts.totalMinutes === null ? "" : String(facts.totalMinutes));
  const [method, setMethod] = useState<CookMethod | null>(facts.method);
  const [makeAhead, setMakeAhead] = useState(facts.makeAhead);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [badMinutes, setBadMinutes] = useState(false);
  const methodLabel = useId();
  const unitId = useId();
  const also = alsoSaved(facts, source);

  async function save() {
    const typed = minutes.trim();
    const total = typed === "" ? null : cleanMinutes(/^\d+$/.test(typed) ? Number(typed) : NaN);
    if (typed !== "" && total === null) {
      setBadMinutes(true);
      return;
    }
    setBadMinutes(false);
    setBusy(true);
    setFailed(false);
    try {
      // Only what was changed here: a time or method the backfill wrote while the sheet was open stays.
      await onSave(changedFacts(opened, { totalMinutes: total, method, makeAhead }));
      onClose();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet label="Time and how it’s cooked" title="Time and how it’s cooked" onClose={onClose}>
      <form
        className="flex flex-col gap-4 px-4 pb-6 pt-1"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <p className="-mt-1 break-words text-small text-ink-soft">{mealName}</p>

        <div className="flex items-end gap-2">
          <TextField
            id="facts-minutes"
            label="Start to table"
            inputMode="numeric"
            autoComplete="off"
            maxLength={4}
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
            aria-describedby={unitId}
            error={badMinutes ? "Use whole minutes, from 1 to 2,880." : undefined}
            className="w-32 shrink-0"
          />
          <span id={unitId} className="flex min-h-11 items-center text-body text-ink">
            minutes
          </span>
        </div>

        <div>
          <p id={methodLabel} className="mb-1 text-small text-ink-soft">
            How it’s cooked
          </p>
          <div role="group" aria-labelledby={methodLabel} className="flex flex-wrap gap-2">
            {METHODS.map(([id, label]) => {
              const on = method === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={on}
                  // Tapping the chosen one clears it: not every meal has one way it's cooked.
                  onClick={() => setMethod(on ? null : id)}
                  className={on ? chosenChip : ghostButton}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <Check checked={makeAhead} onChange={setMakeAhead} label="Can be made ahead">
            <span className="text-body text-ink">Can be made ahead</span>
          </Check>
        </div>

        {also && (
          <section aria-labelledby="facts-also" className="flex flex-col gap-1">
            <h3 id="facts-also" className="font-display text-title text-ink">
              Also saved with this meal
            </h3>
            <p className="text-small text-ink-soft">{also}</p>
          </section>
        )}

        {failed && <ErrorBanner message="That didn’t save. Try again." />}
        <Button variant="main" type="submit" busy={busy} busyLabel="Saving…">
          Save
        </Button>
      </form>
    </Sheet>
  );
}
