"use client";

import { useState } from "react";
import { budgetSentence } from "@/lib/domain/budget";
import { rollDirection } from "@/lib/motion/roll";
import { RollingNumber } from "./RollingNumber";
import { useNextWeek } from "./week/WeekScope";

type Props = {
  totalCents: number;
  targetCents: number;
  cushionCents: number;
  exact: boolean;
  /** Things to buy with no price yet. */
  missing?: number;
  totalTestId?: string;
  /** A line under the lead, before the usual note (the Safeway note: those rows count at Basket's estimate). */
  extraNote?: string | null;
  /** The total that stood here a moment ago (the week just turned from), for the digits to roll from. */
  rollFrom?: string | null;
  /** The total is not known yet: the sentence keeps its place, unseen, so nothing under it moves when it comes. */
  pending?: boolean;
  /** Words in place of " so far" (or " for next week"), as Plan my week's " with these two". */
  tail?: string;
};

/**
 * How the week sits against the budget, in words: "$168 of $200 so far. $32 left, plus $25 wiggle room." While some things
 * have no price yet the total is only a floor, so it says how many instead of how much is left.
 */
export function BudgetSentence({ pending, ...rest }: Props) {
  // A sentence of its own once the total is known: the first one simply stands, and only a change rolls.
  return <Sentence key={pending ? "pending" : "known"} pending={pending} {...rest} />;
}

function Sentence({ pending = false, totalCents, targetCents, cushionCents, exact, totalTestId, extraNote, missing = 0, tail, rollFrom = null }: Props) {
  const next = useNextWeek();
  const [last, setLast] = useState({
    cents: totalCents,
    dir: "up" as "up" | "down",
  });
  if (last.cents !== totalCents) setLast({ cents: totalCents, dir: rollDirection(last.cents, totalCents) });

  const p = budgetSentence(totalCents, targetCents, cushionCents, { exact });
  const note =
    p.noteAmount && p.note.startsWith(p.noteAmount) ? (
      <>
        <span className="text-sale">{p.noteAmount}</span>
        {p.note.slice(p.noteAmount.length)}
      </>
    ) : (
      p.note
    );
  const items = `${missing} ${missing === 1 ? "item" : "items"} not priced yet`;
  const under = p.state === "under";
  // Only words that change while someone looks fade in.
  const [first] = useState(p.note);
  return (
    <section aria-label="Budget" aria-busy={pending || undefined} className={`bk-price min-w-0 text-small ${pending ? "invisible" : ""}`}>
      {/* Two lines on a phone whichever way it is put, so the button under it stays put as prices come in. */}
      <p className={`text-pretty ${targetCents > 0 ? "max-md:min-h-[2lh]" : ""}`}>
        <strong className="font-bold">
          <RollingNumber value={p.total} direction={last.dir} testId={totalTestId} from={rollFrom} />
          {p.of.replace(/\.$/, "")}
        </strong>
        {tail ?? (next ? " for next week" : " so far")}
        {missing > 0 ? `, with ${items}.` : "."}
        {p.note && !(under && missing > 0) && (
          <span key={p.note} className={p.note === first ? undefined : "bk-fade-in"}>
            {" "}
            {note}
          </span>
        )}
      </p>
      {extraNote && <p className="text-ink-soft">{extraNote}</p>}
      {p.caveat && <p className="text-label text-ink-soft">{p.caveat}</p>}
    </section>
  );
}
