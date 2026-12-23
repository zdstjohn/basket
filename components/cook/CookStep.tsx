import type { ReactElement, ReactNode } from "react";
import { IngredientList } from "./IngredientList";
import { NoteBoxes } from "./NoteBoxes";
import { COOK_COPY, cookFactor, notesFor, stepLines, usedInSeveralSteps, type CookLine } from "@/lib/cook/lines";
import type { CookSnapshot } from "@/lib/cook/store";
import { householdServings } from "@/lib/domain/portions";

/** One step: its words large, who eats what differently, and the lines it names. */
export function CookStep({
  snap,
  steps,
  index,
  lines,
  timers,
  timerNote,
}: {
  snap: CookSnapshot;
  steps: string[];
  index: number;
  lines: CookLine[];
  /** The timer buttons for this step's times. */
  timers?: ReactNode;
  /** Under the step's lines, when the step has a time. */
  timerNote?: ReactNode;
}): ReactElement {
  const { meal, people, servingsOverride } = snap;
  const text = steps[index] ?? "";
  const scaled = cookFactor(servingsOverride ?? householdServings(people), meal.baseServings) !== 1;
  const named = stepLines(text, lines, { steps, index });
  return (
    <div className="flex flex-col gap-4">
      <p data-testid="cook-step" className="text-title leading-8 text-ink wide:text-display wide:leading-11">
        {text}
      </p>
      {timers}
      <NoteBoxes notes={notesFor({ steps, index }, meal, people, lines)} />
      {named.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="font-display text-title text-ink">{scaled ? COOK_COPY.stepLinesScaled : COOK_COPY.stepLines}</h2>
          <IngredientList lines={named} inAll={usedInSeveralSteps(steps, lines)} />
        </section>
      )}
      {timerNote}
    </div>
  );
}
