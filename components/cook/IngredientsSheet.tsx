"use client";

import type { ReactElement, ReactNode } from "react";
import { AllergyBox } from "@/components/flags/AllergyBox";
import { Sheet } from "@/components/Sheet";
import { Button } from "@/components/ui/Button";
import { useOffline } from "@/components/verdicts/useDinnerToAsk";
import { ReadyList } from "./GetReady";
import type { CookLine } from "@/lib/cook/lines";
import type { CookSnapshot } from "@/lib/cook/store";
import { mealFlags } from "@/lib/domain/flags";
import { quietLink } from "@/lib/ui";

/** The whole list, any time: the allergy box, What you need, and the ways on from here. */
export function IngredientsSheet({
  snap,
  lines,
  onClose,
  onSetTimer,
  onChangeSteps,
  screenOn,
}: {
  snap: CookSnapshot;
  lines: CookLine[];
  onClose: () => void;
  /** Task 5 wires this; until it is given there is no button. */
  onSetTimer?: () => void;
  /** Given only when the recipe has steps; without it there is no link. */
  onChangeSteps?: () => void;
  screenOn?: ReactNode;
}): ReactElement {
  const offline = useOffline();
  const flags = snap.people.length === 0 ? [] : mealFlags(snap.meal, snap.people);
  return (
    <Sheet label="Ingredients" title="Ingredients" onClose={onClose}>
      <div className="flex flex-col gap-4 px-4 pb-6">
        <AllergyBox flags={flags} people={snap.people} className="" />
        <ReadyList snap={snap} lines={lines} />
        {onSetTimer && (
          <Button variant="ghost" onClick={onSetTimer}>
            Set a timer
          </Button>
        )}
        {screenOn}
        {onChangeSteps && (
          <button type="button" onClick={onChangeSteps} disabled={offline} className={`${quietLink} self-start disabled:opacity-50`}>
            Change the steps
          </button>
        )}
      </div>
    </Sheet>
  );
}
