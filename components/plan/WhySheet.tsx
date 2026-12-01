"use client";

import { useRef } from "react";
import { Check, Minus, Shuffle } from "lucide-react";
import { Sheet, useSheetClose } from "@/components/Sheet";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Photo } from "@/components/ui/Photo";
import { factsLine } from "@/lib/domain/method";
import type { Night } from "@/lib/domain/plan";
import { PLAN_COPY, whyLists, type WordsCtx } from "@/lib/domain/plan-words";
import { hasChange } from "@/lib/domain/scaling";
import type { Person } from "@/lib/domain/types";
import type { Day } from "@/lib/domain/weeks";
import { quietLink } from "@/lib/ui";
import { dayName } from "@/lib/week/format";
import { joinNames, swapPeople } from "@/lib/week/note";
import type { PlanMeal } from "./usePlanDraft";

type Props = {
  day: Day;
  night: Extract<Night, { kind: "draft" }>;
  meal: PlanMeal;
  people: Person[];
  ctx: WordsCtx;
  onTryAnother: () => void;
  onLeaveOpen: () => void;
  onClose: () => void;
};

function Reasons({ head, lines, icon }: { head: string; lines: string[]; icon: typeof Check }) {
  if (lines.length === 0) return null;
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-label bk-caps text-ink-soft">{head}</h3>
      <ul className="flex flex-col gap-2">
        {lines.map((l) => (
          <li key={l} className="flex items-start gap-3 text-small text-ink">
            <Icon icon={icon} size={18} className="mt-0.5" />
            <span className="min-w-0 break-words">{l}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The sheet's inside: a choice closes the sheet first, and the draft changes once it has left (`after`). */
function WhyBody({ day, night, meal, people, ctx, onTryAnother, onLeaveOpen, after }: Omit<Props, "onClose"> & { after: (act: () => void) => void }) {
  const close = useSheetClose();
  const { forIt, against } = whyLists(night.points, ctx);
  const facts = factsLine(meal.facts, meal.site);
  // Like the card's own line (dayNote): someone with their own change on the swap's food is not named here (M11).
  const vegSwap = meal.meal.vegSwap;
  const swappers = vegSwap ? swapPeople(meal.meal, people).filter((p) => !hasChange(meal.meal, p, vegSwap.canonical)) : [];
  const swap = swappers.length > 0 ? vegSwap : null;
  const leave = (act: () => void) => {
    after(act);
    close();
  };

  return (
    <div className="flex flex-col gap-4 px-4 pb-6 pt-1">
      <p className="-mt-1 text-small text-ink-soft">
        {dayName(day)} · {PLAN_COPY.draftTag.toLowerCase()}
      </p>

      <div className="flex items-center gap-3">
        <Photo src={meal.photo} name={meal.meal.name} crop="thumb" className="w-16 shrink-0 rounded-sm" />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="break-words text-body font-semibold text-ink">{meal.meal.name}</span>
          {facts && <span className="break-words text-small text-ink-soft">{facts}</span>}
        </span>
      </div>

      <Reasons head="For it" lines={forIt} icon={Check} />
      <Reasons head="Against it" lines={against} icon={Minus} />

      {swap && (
        <p className="rounded-md bg-sunk p-3 text-small text-ink">
          <strong className="font-bold">
            {joinNames(swappers)}: {swap.canonical} instead.
          </strong>
          {PLAN_COPY.swapTail}
        </p>
      )}

      <div className="grid grid-cols-2 gap-2">
        <Button
          variant="ghost"
          aria-disabled={night.exhausted || undefined}
          onClick={() => {
            if (!night.exhausted) leave(onTryAnother);
          }}
        >
          <Icon icon={Shuffle} size={18} />
          Try another
        </Button>
        <Button variant="ghost" onClick={() => leave(onLeaveOpen)}>
          Leave this night open
        </Button>
      </div>

      {meal.sourceUrl && (
        <a href={meal.sourceUrl} target="_blank" rel="noopener noreferrer" className={`${quietLink} self-start`}>
          Open the full recipe<span className="sr-only"> (opens in a new tab)</span>
        </a>
      )}
    </div>
  );
}

/** Why this dinner: what the draft weighed for and against it, in words only. */
export function WhySheet({ onClose, ...rest }: Props) {
  // Try another and Leave this night open change the draft once the sheet has gone, so it never changes under it.
  const pending = useRef<(() => void) | null>(null);
  return (
    <Sheet
      label="Why this dinner"
      title="Why this dinner"
      onClose={() => {
        const act = pending.current;
        pending.current = null;
        onClose();
        act?.();
      }}
    >
      <WhyBody
        {...rest}
        after={(act) => {
          pending.current = act;
        }}
      />
    </Sheet>
  );
}
