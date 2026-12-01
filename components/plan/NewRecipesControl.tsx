"use client";

import { Segmented } from "@/components/ui/Segmented";
import { PLAN_COPY } from "@/lib/domain/plan-words";

type Count = 0 | 1 | 2 | 3;
type Id = "0" | "1" | "2" | "3";

const OPTIONS: { id: Id; label: string }[] = [
  { id: "0", label: "None" },
  { id: "1", label: "1" },
  { id: "2", label: "2" },
  { id: "3", label: "3" },
];

/** How many new recipes the draft tries, and a plain line when none came this time. */
export function NewRecipesControl({
  count,
  none,
  onChange,
}: {
  count: Count;
  /** No new recipe is on the draft though some were wanted. */
  none: boolean;
  onChange: (n: Count) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <p className="text-small font-semibold text-ink">{PLAN_COPY.newRecipes}</p>
        <div className="w-full max-w-56">
          <Segmented<Id>
            label={PLAN_COPY.newRecipes}
            options={OPTIONS}
            value={String(count) as Id}
            onChange={(id) => onChange(Number(id) as Count)}
          />
        </div>
      </div>
      {none && count !== 0 && <p className="text-small text-ink-soft">{PLAN_COPY.noNew}</p>}
    </div>
  );
}
