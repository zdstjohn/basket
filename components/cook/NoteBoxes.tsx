import type { ReactElement } from "react";
import { Qty } from "@/components/ui/Qty";
import type { StepNote } from "@/lib/cook/lines";
import { kitchenQty } from "@/lib/domain/units";

/** Who eats what differently: a swap in a quiet box, a change in a bordered one. */
export function NoteBoxes({ notes }: { notes: StepNote[] }): ReactElement | null {
  if (notes.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      {notes.map((note, i) =>
        note.tone === "swap" ? (
          <p key={i} data-testid="swap-note" className="rounded-md bg-surface p-3 text-body text-ink">
            <strong className="font-semibold">{note.who}:</strong> <Qty q={kitchenQty(note.line.qty)} /> {note.line.canonical} instead of the{" "}
            {note.instead}.
          </p>
        ) : (
          <p key={i} data-testid="change-note" className="rounded-md border border-line p-3 text-body text-ink">
            {note.who && <strong className="font-semibold">{note.who}: </strong>}
            {note.text}
          </p>
        ),
      )}
    </div>
  );
}
