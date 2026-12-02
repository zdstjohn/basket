"use client";

import type { ReactElement } from "react";
import { DinnerTiles } from "@/components/DinnerTiles";
import type { MealRow } from "@/lib/db/rows";
import type { Person } from "@/lib/domain/types";
import type { Dinner, Verdict } from "@/lib/domain/verdicts";
import type { Day } from "@/lib/domain/weeks";
import type { PlanShow } from "@/lib/use-up/actions";
import type { UseUpDinner } from "@/lib/use-up/match";
import { USE_UP_COPY, usesLine } from "@/lib/use-up/words";

/** "Dinners that use them": the shared dinner tiles, each with its uses line. */
export function UseUpDinners({
  dinners,
  ...rest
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
  const tiles = dinners.map(({ row, used }) => {
    const uses = usesLine(used);
    return {
      row,
      line: (
        <span data-testid="use-up-uses" className="block text-label">
          <strong className="font-semibold text-ink">{uses.strong}</strong> <span className="text-ink-soft">{uses.rest}</span>
        </span>
      ),
    };
  });
  return (
    <DinnerTiles
      dinners={tiles}
      itemTestId="use-up-dinner"
      toastTestId="use-up-plan"
      anywayLabel={USE_UP_COPY.anyway}
      {...rest}
    />
  );
}
