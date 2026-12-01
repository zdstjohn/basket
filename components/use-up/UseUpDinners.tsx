"use client";

import { useState, type ReactElement } from "react";
import { Plus } from "lucide-react";
import { MadeLine } from "@/components/FavoritesBrowser";
import { AllergyWarning } from "@/components/flags/AllergyWarning";
import { cardFlagText, FlagLines, flagsOf } from "@/components/flags/FlagLines";
import { MealTile } from "@/components/MealTile";
import { IconButton } from "@/components/ui/Button";
import { Toast } from "@/components/ui/Toast";
import { toMeal } from "@/lib/db/queries/meals";
import type { MealRow } from "@/lib/db/rows";
import type { Person } from "@/lib/domain/types";
import { lastHad, latestAnswer, mealLine, type Dinner, type Verdict } from "@/lib/domain/verdicts";
import type { Day } from "@/lib/domain/weeks";
import type { PlanShow } from "@/lib/use-up/actions";
import type { UseUpDinner } from "@/lib/use-up/match";
import { isAddedLine, USE_UP_COPY, usesLine } from "@/lib/use-up/words";
import { dayName } from "@/lib/week/format";

type Warn = Extract<PlanShow, { warn: unknown }>["warn"];

/**
 * "Dinners that use them": the Favorites grid, each tile with its uses line, how it went and its flag lines.
 * "+" asks first when a dinner lists an allergy: nothing is written until "Add anyway", and that answer goes back
 * with the dinner it was shown for, never another.
 * The answer to "+" is the shared toast, pinned above the nav, so it is seen from any tile however far down the grid,
 * and a failed write is never out of sight.
 */
export function UseUpDinners({
  dinners,
  photos,
  people,
  verdicts,
  dinnerDates,
  today,
  nextNight,
  offline,
  plan,
}: {
  dinners: UseUpDinner[];
  photos: Record<string, string | null>;
  people: Person[];
  verdicts: Verdict[];
  dinnerDates: Dinner[];
  today: string;
  nextNight: Day | null;
  offline: boolean;
  plan: (row: MealRow, acknowledged?: string) => Promise<PlanShow>;
}): ReactElement {
  // n remounts the toast, so the same sentence twice stays up for its full time after the second tap.
  const [say, setSay] = useState<{ text: string; n: number } | null>(null);
  const show = (text: string) => setSay((prev) => ({ text, n: (prev?.n ?? 0) + 1 }));
  const [busy, setBusy] = useState(false);
  // The warning and its dinner, held together.
  const [warning, setWarning] = useState<{ row: MealRow; warn: Warn } | null>(null);

  const run = async (row: MealRow, acknowledged?: string) => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await plan(row, acknowledged);
      if ("warn" in r) {
        setWarning({ row, warn: r.warn });
      } else {
        show(r.say);
      }
    } catch {
      show(USE_UP_COPY.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {dinners.length > 0 && (
        <ul className="grid grid-cols-2 items-start gap-2">
          {dinners.map(({ row, used }) => {
            const meal = toMeal(row);
            const uses = usesLine(used);
            const line = mealLine({
              verdict: latestAnswer(verdicts, row.id),
              lastHad: lastHad(dinnerDates, row.id, today),
              timesPlanned: row.times_planned,
            });
            const label = nextNight ? `Add ${row.name} to ${dayName(nextNight)}${cardFlagText(meal, people)}` : `Add ${row.name}`;
            return (
              <li key={row.id} data-testid="use-up-dinner">
                <MealTile
                  name={row.name}
                  photo={photos[row.id] ?? null}
                  preview={row.photo_preview}
                  width={row.photo_width}
                  hint={false}
                  lines={
                    <>
                      <span data-testid="use-up-uses" className="block text-label">
                        <strong className="font-semibold text-ink">{uses.strong}</strong> <span className="text-ink-soft">{uses.rest}</span>
                      </span>
                      <MadeLine strong={line.strong} rest={line.rest} />
                      <FlagLines flags={flagsOf(meal, people)} people={people} />
                    </>
                  }
                  trailing={
                    <span className="mt-1 flex justify-end">
                      <IconButton
                        icon={Plus}
                        size={18}
                        label={label}
                        disabled={nextNight === null || offline || busy}
                        onClick={() => void run(row)}
                        className="bg-sunk"
                      />
                    </span>
                  }
                />
              </li>
            );
          })}
        </ul>
      )}
      {say && (
        <Toast
          key={say.n}
          message={say.text}
          tone={isAddedLine(say.text) ? "ok" : "bad"}
          onDone={() => setSay(null)}
          testId="use-up-plan"
        />
      )}
      {warning && (
        <AllergyWarning
          name={warning.warn.name}
          flags={warning.warn.flags}
          people={warning.warn.people}
          anywayLabel={USE_UP_COPY.anyway}
          onPick={() => setWarning(null)}
          onAnyway={() => {
            const { row, warn } = warning;
            setWarning(null);
            void run(row, warn.key);
          }}
        />
      )}
    </>
  );
}
