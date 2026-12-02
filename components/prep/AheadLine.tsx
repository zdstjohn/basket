"use client";

import { useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { AheadSheet } from "@/components/prep/AheadSheet";
import type { MealRow } from "@/lib/db/rows";
import type { Database } from "@/lib/db/types";
import { aheadLine, cleanPrep } from "@/lib/domain/prep";
import { quietLink } from "@/lib/ui";

/**
 * "Ahead: soak the dried beans the night before" on the dinner's sheet, with Edit (Add when nothing is found).
 * Nothing at all until the meal's list has been worked out (prep null); that happens when the week or favorites load.
 */
export function AheadLine({
  sb,
  meal,
  dinnerTime,
  onChanged,
}: {
  sb: SupabaseClient<Database>;
  meal: MealRow;
  dinnerTime: string;
  onChanged: () => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  // A row read before the prep column existed has none at all: the same as not worked out yet.
  if (meal.prep === null || meal.prep === undefined) return null;
  const items = cleanPrep(meal.prep);
  const line = aheadLine(items, dinnerTime);
  return (
    <>
      <div data-testid="meal-ahead" className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="break-words text-small text-ink">
            <span className="font-semibold">Ahead:</span> {line ?? "nothing found"}
          </p>
        </div>
        <button type="button" onClick={() => setEditing(true)} className={`${quietLink} min-w-11 shrink-0 justify-center px-2`}>
          {line === null ? "Add" : "Edit"}
        </button>
      </div>
      {editing && (
        <AheadSheet
          sb={sb}
          mealId={meal.id}
          mealName={meal.name}
          items={items}
          dinnerTime={dinnerTime}
          onChanged={onChanged}
          onClose={() => setEditing(false)}
        />
      )}
    </>
  );
}
