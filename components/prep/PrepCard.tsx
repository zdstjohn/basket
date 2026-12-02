"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { Button } from "@/components/ui/Button";
import { usePrepToDo } from "@/components/prep/usePrepToDo";
import type { Household } from "@/lib/db/rows";
import type { Database } from "@/lib/db/types";

/**
 * "To do ahead" on This week: what tonight's and tomorrow's dinners need done in advance. One Done clears the step
 * for the whole household; the other phone's card follows through the week's realtime. Nothing due, no card.
 */
export function PrepCard({ household, sb, changes }: { household: Household; sb: SupabaseClient<Database>; changes: number }) {
  const { list, mark, error, offline } = usePrepToDo(household, sb, changes);
  if (list.length === 0) return null;

  return (
    <section aria-label="To do ahead" className="bk-gutter mt-2">
      <div className="rounded-md border border-line bg-surface px-3 pt-2 pb-1">
        <h2 className="text-heading text-ink">To do ahead</h2>
        <ul>
          {list.map(({ row, done }, i) => (
            <li key={row.key} className={`flex items-center gap-3 py-2 ${i > 0 ? "border-t border-line" : ""}`}>
              <div className="min-w-0 flex-1">
                <p className={`text-small font-semibold ${done ? "text-ink-soft" : row.soon ? "text-ink" : "text-ink-soft"}`}>
                  {done ? "Done" : row.when}
                </p>
                <p className="break-words text-body font-semibold text-ink">{row.what}</p>
                <p className="break-words text-small text-ink-soft">{row.forMeal}</p>
              </div>
              {done ? (
                <Button
                  variant="ghost"
                  disabled={offline}
                  aria-label={`Undo: ${row.what}`}
                  onClick={() => void mark(row, false)}
                  className="min-w-11 shrink-0 border-transparent"
                >
                  Undo
                </Button>
              ) : (
                <Button
                  variant="ghost"
                  disabled={offline}
                  aria-label={`Done: ${row.what}`}
                  onClick={() => void mark(row, true)}
                  className="min-w-16 shrink-0"
                >
                  Done
                </Button>
              )}
            </li>
          ))}
        </ul>
        {offline && <p className="pt-0.5 pb-2 text-small text-ink-soft">You’re offline. Mark it done when you’re back.</p>}
        {error && (
          <p role="alert" className="pt-0.5 pb-2 text-small text-error">
            That didn’t save. Try again.
          </p>
        )}
      </div>
    </section>
  );
}
