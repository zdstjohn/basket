"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { useSayWeek } from "@/components/week/WeekScope";
import { Sheet, useSheetClose } from "@/components/Sheet";
import { Button, IconButton } from "@/components/ui/Button";
import { Photo } from "@/components/ui/Photo";
import { ErrorBanner } from "@/components/ui/states";
import { AllergyBox } from "@/components/flags/AllergyBox";
import { leftoverFailure } from "@/components/leftovers/errors";
import { NightPicker } from "@/components/leftovers/NightPicker";
import { useOffline } from "@/components/verdicts/useDinnerToAsk";
import type { SupabaseClient } from "@supabase/supabase-js";
import { toMeal } from "@/lib/db/queries/meals";
import { cookDouble, DinnerGoneError, moveLeftover, removeLeftover } from "@/lib/db/queries/weeks";
import type { MealRow, WeekMeal } from "@/lib/db/rows";
import type { Database } from "@/lib/db/types";
import { mealFlags } from "@/lib/domain/flags";
import { defaultChoice, doubleServings, nightChoices } from "@/lib/domain/leftovers";
import { householdServings } from "@/lib/domain/portions";
import type { Person } from "@/lib/domain/types";
import type { Day } from "@/lib/domain/weeks";
import { ghostButton } from "@/lib/ui";
import { dayName } from "@/lib/week/format";
import { leftoverSheetCopy, OFFLINE_LINE, swapDoubleLine } from "@/lib/week/leftover-copy";

const FAILURE = "We couldn’t change that. Try again.";

/** A leftovers night opened from the week: where it comes from, move it, take it off. */
export function LeftoverSheet({
  sb,
  leftover,
  cook,
  meal,
  photo,
  people,
  nights,
  mealNames,
  weekDays,
  busyDays,
  onClose,
  onNotice,
  onChanged,
}: {
  sb: SupabaseClient<Database>;
  leftover: WeekMeal;
  cook: WeekMeal | null;
  meal: MealRow;
  photo: string | null;
  people: Person[];
  nights: WeekMeal[];
  mealNames: Record<string, string>;
  weekDays: Day[];
  busyDays: Day[];
  onClose: () => void;
  /** A line for the week to show once this sheet is gone (e.g. the dinner vanished). */
  onNotice?: (text: string) => void;
  onChanged: () => Promise<void>;
}) {
  const sayWeek = useSayWeek();
  const online = !useOffline();
  const [view, setView] = useState<"main" | "pick">("main");
  // Focus goes back to "Move to another night" when the picker is left without moving.
  const opener = useRef<HTMLButtonElement>(null);
  const wasPicking = useRef(false);
  useEffect(() => {
    if (view === "pick") wasPicking.current = true;
    else if (wasPicking.current) {
      wasPicking.current = false;
      opener.current?.focus();
    }
  }, [view]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const day = leftover.day as Day;
  const domainMeal = toMeal(meal);
  const swapLine = swapDoubleLine(domainMeal, people);
  // The same food for the same people: the same allergy warning as its cooking night. Read-only here (no dismiss,
  // no leave-out or swap): the choice was made on the cooking night and already shaped what was bought.
  const flags = people.length === 0 ? [] : mealFlags(domainMeal, people);
  const daysBefore = cook ? weekDays.indexOf(day) - weekDays.indexOf(cook.day as Day) : 0;
  const copy = cook ? leftoverSheetCopy(meal.name, day, cook.day as Day, daysBefore, swapLine) : null;

  async function run(action: () => Promise<void>, picked: Day | null) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await onChanged();
      onClose();
    } catch (e) {
      // Said on the week first: the reload below can take this sheet away (its row gone), and a line set only
      // here would then land on nothing.
      const message = e instanceof DinnerGoneError ? e.message : leftoverFailure(e, picked, FAILURE);
      onNotice?.(message);
      if (!(e instanceof DinnerGoneError)) setError(message);
      // Rebuild the choices from what the other phone has now.
      await onChanged().catch(() => undefined);
      if (e instanceof DinnerGoneError) onClose();
    } finally {
      setBusy(false);
    }
  }

  const choices = cook
    ? nightChoices({ cookDay: cook.day as Day, slot: leftover.slot, weekDays, rows: nights, busy: busyDays, cookId: cook.id })
    : [];
  const takenNames: Record<string, string> = {};
  for (const c of choices) if (c.taken === "dinner" && c.takenMealId) takenNames[c.day] = mealNames[c.takenMealId] ?? "A dinner";

  return (
    <Sheet label="Leftovers" onClose={onClose}>
      {view === "pick" && cook ? (
        <NightPicker
          mode="move"
          mealName={meal.name}
          cookDay={cook.day as Day}
          choices={choices}
          takenNames={takenNames}
          swapLine={swapLine}
          flags={flags}
          people={people}
          initial={defaultChoice(choices)}
          busy={busy}
          error={error}
          showUsual={false}
          onConfirm={(picked) =>
            void run(
              () =>
                picked === null
                  ? cookDouble(sb, cook, Number(cook.servings_override ?? doubleServings(householdServings(people))), null)
                  : picked === day
                    ? Promise.resolve()
                    : moveLeftover(sb, leftover.id, picked),
              picked,
            )
          }
          onUsual={() => undefined}
          onBack={() => {
            setError(null);
            setView("main");
          }}
        />
      ) : (
        <div className="flex flex-col gap-3 pb-6">
          <div className="flex items-start justify-between gap-2 pl-4 pr-2">
            <div className="min-w-0">
              <h2 className="break-words font-display text-title text-ink">Leftovers</h2>
              <p className="text-small text-ink-soft">{dayName(day)} dinner</p>
            </div>
            <CloseButton />
          </div>
          <div className="flex flex-col gap-3 px-4">
            <div className="flex items-center gap-3 rounded-md bg-surface shadow-card p-2">
              <Photo src={photo} name={meal.name} crop="thumb" preview={meal.photo_preview} className="w-14 shrink-0 rounded-sm" />
              <div className="min-w-0 flex-1">
                <p className="break-words text-small font-semibold text-ink">{meal.name}</p>
                {copy && <p className="text-small text-ink-soft">{copy.when}</p>}
              </div>
            </div>
            <AllergyBox flags={flags} people={people} className="" />
            <p className="text-body text-ink">{copy ? copy.nothing : `Nothing to buy for ${dayName(day)}.`}</p>
            {cook && (
              <button ref={opener} type="button" disabled={busy || !online} onClick={() => setView("pick")} className={`${ghostButton} w-full`}>
                Move to another night
              </button>
            )}
            <div className="flex flex-col gap-1">
              {copy && <p className="text-small text-ink-soft">{copy.undo}</p>}
              <Button variant="danger" disabled={!online} busy={busy} onClick={() => void run(() => removeLeftover(sb, leftover), null)} className="w-full">
                Take off {dayName(day)}
              </Button>
            </div>
            {!online && <p className="text-small text-ink-soft">{sayWeek(OFFLINE_LINE)}</p>}
            {error && <ErrorBanner message={error} />}
          </div>
        </div>
      )}
    </Sheet>
  );
}

/** The sheet's Close button; it uses the sheet's own exit. */
function CloseButton() {
  const close = useSheetClose();
  return <IconButton icon={X} label="Close" onClick={close} />;
}
