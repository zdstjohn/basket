"use client";

import { useLayoutEffect, useRef, type ReactElement, type ReactNode } from "react";
import { turnWords } from "@/lib/motion/moves";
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
  // The next step's words come up as the last one's go out over the top; going back, the other way round.
  const number = useRef<HTMLSpanElement>(null);
  const words = useRef<HTMLParagraphElement>(null);
  const last = useRef({ index, text });
  useLayoutEffect(() => {
    const was = last.current;
    last.current = { index, text };
    if (was.index === index) return;
    const dir = index > was.index ? 1 : -1;
    turnWords(
      [
        { el: number.current, was: String(was.index + 1) },
        { el: words.current, was: was.text },
      ],
      dir,
    );
  }, [index, text]);
  return (
    <div className="relative flex flex-col gap-4">
      <div className="relative flex items-center gap-[var(--bk-photo-gap)]">
        {/* As wide as the widest number of this recipe, so the words beside it stay put from step to step. */}
        <span ref={number} aria-hidden="true" style={{ minWidth: `${String(steps.length).length * 1.05}ch` }} className="font-display text-numeral text-accent">
          {index + 1}
        </span>
        <h1 className="min-w-0 text-body font-normal text-ink-soft">
          <span aria-hidden="true">
            of {steps.length} {steps.length === 1 ? "step" : "steps"}
          </span>
          <span className="sr-only">
            Step {index + 1} of {steps.length}
          </span>
          <span className="block break-words">{meal.name}</span>
        </h1>
      </div>
      <p ref={words} data-testid="cook-step" className="font-display text-step text-pretty text-ink wide:text-display">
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
