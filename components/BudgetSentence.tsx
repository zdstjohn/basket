"use client";

import { useState } from "react";
import { budgetSentence } from "@/lib/domain/budget";
import { rollDirection } from "@/lib/motion/roll";
import { RollingNumber } from "./RollingNumber";

/** How full the budget bar is, 0 to 100: the share of the target spent, stopping at the target. */
export function budgetFill(totalCents: number, targetCents: number): number {
  if (!(targetCents > 0) || !(totalCents > 0)) return 0;
  return Math.min(100, Math.round((totalCents / targetCents) * 100));
}

type Props = {
  totalCents: number;
  targetCents: number;
  cushionCents: number;
  exact: boolean;
  /** Things to buy with no price yet: the total then reads "at least". */
  missing?: number;
  totalTestId?: string;
  /** A line under the lead, before the usual note (the Safeway note: those rows count at Basket's estimate). */
  extraNote?: string | null;
};

/**
 * How the week sits against the budget, as a sentence, with a plum bar under it (Pantry shelf, owner's pick Dec 15).
 * The bar fills to the target and stops; going past it is said in words, never in red. Screen readers get the sentence.
 */
export function BudgetSentence({ totalCents, targetCents, cushionCents, exact, missing = 0, totalTestId, extraNote }: Props) {
  const [last, setLast] = useState({
    cents: totalCents,
    dir: "up" as "up" | "down",
  });
  if (last.cents !== totalCents) setLast({ cents: totalCents, dir: rollDirection(last.cents, totalCents) });

  const p = budgetSentence(totalCents, targetCents, cushionCents, { exact, missing });
  const note =
    p.noteAmount && p.note.startsWith(p.noteAmount) ? (
      <>
        <span className="text-sale">{p.noteAmount}</span>
        {p.note.slice(p.noteAmount.length)}
      </>
    ) : (
      p.note
    );
  return (
    <section aria-label="Budget" className="bk-price text-small">
      <p>
        {p.lead}
        <strong className="font-bold">
          <RollingNumber value={p.total} direction={last.dir} testId={totalTestId} />
        </strong>
        {p.of}
      </p>
      <span aria-hidden="true" data-testid="budget-bar" className="my-1 block h-2 overflow-hidden rounded-pill bg-sunk">
        <span
          className="block h-full rounded-pill bg-accent transition-[width] duration-[var(--bk-dur-base)] ease-out"
          style={{ width: `${budgetFill(totalCents, targetCents)}%` }}
        />
      </span>
      {extraNote && <p className="text-ink-soft">{extraNote}</p>}
      {p.note && (
        <p key={p.note} className="bk-fade-in text-ink-soft" style={{ animationDelay: "120ms" }}>
          {note}
        </p>
      )}
      {p.caveat && <p className="text-label text-ink-soft">{p.caveat}</p>}
    </section>
  );
}
