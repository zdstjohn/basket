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
      <div className="flex items-center gap-4">
        <span aria-hidden="true" className="font-display text-[5.25rem] font-medium leading-[0.86] text-accent">
          {index + 1}
        </span>
        <h1 className="min-w-0 text-small font-normal text-ink-soft">
          <span aria-hidden="true">
            of {steps.length} {steps.length === 1 ? "step" : "steps"}
          </span>
          <span className="sr-only">
            Step {index + 1} of {steps.length}
          </span>
          <span className="block break-words">{meal.name}</span>
        </h1>
      </div>
      <p data-testid="cook-step" className="font-display text-[1.875rem] leading-[2.375rem] text-pretty text-ink wide:text-[2.5rem] wide:leading-[3rem]">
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
