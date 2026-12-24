"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import type { SupabaseClient } from "@supabase/supabase-js";
import { removeWeekMeals, UndoFailedError } from "@/lib/db/queries/plan";
import type { Database } from "@/lib/db/types";
import { addedLine, PLAN_COPY, undoFailedLine } from "@/lib/domain/plan-words";
import type { Day } from "@/lib/domain/weeks";
import { ADDED_MS, clearAdded, markAdded, type AddedNote } from "@/lib/plan/added";

/**
 * What "Use this week" just did, said on This week for a minute, with Undo. Undo takes off only the dinners it added
 * (never the "already planned" nights). A failure keeps the line and says what happened; a retry tries only the
 * dinners still to take off.
 */
export function AddedLine({
  sb,
  note,
  onUndone,
  onChanged,
}: {
  sb: SupabaseClient<Database>;
  note: AddedNote;
  onUndone: (kept: Day[]) => void;
  onChanged: () => Promise<void>;
}) {
  // `gone`: Undo finished. `expired`: the minute is up, but the line stays while Undo runs or its error shows (M9).
  const [gone, setGone] = useState(false);
  const [expired, setExpired] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The dinners still to take off: all of them, until an Undo fails part way.
  const [left, setLeft] = useState(note.added);
  // Nights an earlier, part-failed try left alone because they changed since: said once Undo finishes.
  const [keptSoFar, setKeptSoFar] = useState<Day[]>([]);

  // The line leaves when the note is a minute old.
  useEffect(() => {
    const id = setTimeout(() => setExpired(true), Math.max(0, note.at + ADDED_MS - Date.now()));
    return () => clearTimeout(id);
  }, [note.at]);

  if (gone || (expired && !busy && !error)) return null;
  const { strong, rest } = addedLine({ ...note, added: note.added.map((a) => a.day) });

  async function undo() {
    setBusy(true);
    setError(null);
    try {
      const r = await removeWeekMeals(sb, left);
      clearAdded();
      setGone(true);
      onUndone([...keptSoFar, ...r.kept]);
      await onChanged().catch(() => undefined);
    } catch (e) {
      if (e instanceof UndoFailedError) {
        const failed = new Set(e.result.failed);
        const still = left.filter((a) => failed.has(a.day));
        setLeft(still);
        setKeptSoFar((k) => [...k, ...e.result.kept]);
        // Coming back within the minute offers Undo for the same dinners still to take off, at the same time left.
        markAdded({ ...note, added: still }, note.weekStart, undefined, note.at);
        setError(undoFailedLine(e.result));
        // Some came off: the week shows it.
        if (e.result.removed.length > 0 || e.result.kept.length > 0) await onChanged().catch(() => undefined);
      } else {
        setError(PLAN_COPY.undoFailed);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="bk-gutter">
      <div data-testid="plan-added" className="flex flex-col gap-1 rounded-md bg-sunk py-1 pl-3 pr-1 text-small text-ink">
        <div className="flex items-center gap-2">
          <p className="min-w-0 flex-1 py-2">
            <span className="font-bold">{strong}</span>
            {rest && <> {rest}</>}
          </p>
          {left.length > 0 && (
            <Button variant="ghost" className="shrink-0 ring-transparent" busy={busy} busyLabel="Undoing…" onClick={() => void undo()}>
              Undo
            </Button>
          )}
        </div>
        {error && <p className="pb-2 pr-2 font-semibold text-error">{error}</p>}
      </div>
    </div>
  );
}
