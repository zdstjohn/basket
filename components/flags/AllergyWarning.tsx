"use client";

import type { ReactElement } from "react";
import { AllergyBox } from "@/components/flags/AllergyBox";
import { Sheet } from "@/components/Sheet";
import { Button } from "@/components/ui/Button";
import type { Flag } from "@/lib/domain/flags";
import type { Person } from "@/lib/domain/types";

/** The sheet before an allergen dinner is added: the red box, "Pick a different dinner" first, then the add-anyway button. */
export function AllergyWarning({
  name,
  flags,
  people,
  anywayLabel,
  pickLabel = "Pick a different dinner",
  onPick,
  onAnyway,
}: {
  name: string;
  flags: Flag[];
  people: Person[];
  anywayLabel: string;
  pickLabel?: string;
  onPick: () => void;
  onAnyway: () => void;
}): ReactElement {
  return (
    <Sheet label="Allergy" title={name} onClose={onPick}>
      <div className="pb-4">
        <AllergyBox flags={flags} people={people} />
        <div className="mx-4 mt-3 grid gap-2">
          <Button variant="main" onClick={onPick}>
            {pickLabel}
          </Button>
          <Button variant="ghost" onClick={onAnyway}>
            {anywayLabel}
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
