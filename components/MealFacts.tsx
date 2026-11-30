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
      {getting ? (
        <p role="status" className="min-w-0 break-words text-small text-ink-soft">
          Getting this recipe’s time and steps…
        </p>
      ) : (
        <p className={`min-w-0 break-words text-small ${line ? "text-ink" : "text-ink-soft"}`}>{line ?? "No time saved yet"}</p>
      )}
      {onEdit && (
        <button type="button" onClick={onEdit} className={`${quietLink} min-w-11 shrink-0 justify-center px-2`}>
          {line ? "Edit" : "Add"}
        </button>
      )}
    </div>
  );
}
