"use client";

import { factsLine } from "@/lib/domain/method";
import { useFactsFetching } from "@/lib/list/facts-client";
import { quietLink } from "@/lib/ui";
import type { MealFacts as Facts } from "@/lib/domain/types";

/**
 * "30 min · Stovetop · ★ 4.7 from 1,203 ratings". With `onEdit` it carries a 44 px "Edit" ("Add" when nothing is saved)
 * and says "No time saved yet" when empty; without it (the recipe page) an empty line shows nothing. While a saved
 * meal's recipe page is being read (`mealId`), it says so instead; the realtime update then redraws it. No animation.
 */
export function MealFacts({
  facts,
  source = null,
  mealId,
  onEdit,
  className = "",
}: {
  facts: Facts;
  source?: string | null;
  mealId?: string;
  onEdit?: () => void;
  className?: string;
}) {
  const getting = useFactsFetching(mealId ?? "");
  const line = factsLine(facts, source);
  if (!line && !onEdit && !getting) return null;
  return (
    <div data-testid="meal-facts" className={`flex items-center justify-between gap-3 ${className}`}>
      {/* One live region whose text changes, so a screen reader hears "Getting…" and then the line. */}
      <div role={mealId ? "status" : undefined} className="min-w-0">
        <p className={`break-words text-small ${line && !getting ? "text-ink" : "text-ink-soft"}`}>
          {getting ? "Getting this recipe’s time and steps…" : (line ?? "No time saved yet")}
        </p>
      </div>
      {onEdit && (
        <button type="button" onClick={onEdit} className={`${quietLink} min-w-11 shrink-0 justify-center px-2`}>
          {line ? "Edit" : "Add"}
        </button>
      )}
    </div>
  );
}
