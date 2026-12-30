import type { ReactElement, ReactNode } from "react";
import { AllergyBox } from "@/components/flags/AllergyBox";
import { IngredientList } from "./IngredientList";
import { NoteBoxes } from "./NoteBoxes";
import { COOK_COPY, notesFor, scaleLine, cookFactor, type CookLine } from "@/lib/cook/lines";
import type { CookSnapshot } from "@/lib/cook/store";
import { mealFlags } from "@/lib/domain/flags";
import { householdServings } from "@/lib/domain/portions";
import { formatMinutes } from "@/lib/week/format";
import { quietLink } from "@/lib/ui";

/** "What you need": the heading, the line on why the amounts differ from the step's, and every line. */
export function ReadyList({ snap, lines, title }: { snap: CookSnapshot; lines: CookLine[]; /** The dish's name, where several lists stand together. */ title?: string }): ReactElement {
  const { meal, people, servingsOverride } = snap;
  const factor = cookFactor(servingsOverride ?? householdServings(people), meal.baseServings);
  const heading = factor === 1 ? COOK_COPY.readyAsWritten(meal.baseServings) : COOK_COPY.readyScaled;
  const why = scaleLine(meal, people, servingsOverride);
  return (
    <section className="flex flex-col gap-2">
      <h2 className="break-words font-display text-title text-ink">{title ?? heading}</h2>
      {title && <p className="text-small text-ink-soft">{heading}</p>}
      {why && <p className="text-small text-ink-soft">{why}</p>}
      <IngredientList lines={lines} />
    </section>
  );
}

/** Get ready: the name, what to know first, and everything to have out before step 1. */
export function GetReady({
  snap,
  lines,
  offlineNote,
  below,
}: {
  snap: CookSnapshot;
  lines: CookLine[];
  /** True when this recipe came from the phone and there is no signal. */
  offlineNote: boolean;
  /** Anything that sits under the list (the screen-on line). */
  below?: ReactNode;
}): ReactElement {
  const { meal, people, steps, totalMinutes, sourceUrl, sourceName } = snap;
  const flags = people.length === 0 ? [] : mealFlags(meal, people);
  const bits: ReactNode[] = [];
  if (steps && steps.length > 0) bits.push(`${steps.length} ${steps.length === 1 ? "step" : "steps"}`);
  if (totalMinutes !== null) bits.push(formatMinutes(totalMinutes));
  if (sourceName) {
    bits.push(
      sourceUrl ? (
        <a key="source" href={sourceUrl} target="_blank" rel="noopener noreferrer" className={quietLink}>
          from {sourceName}
        </a>
      ) : (
        `from ${sourceName}`
      ),
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <p className="text-small font-semibold text-accent">Get ready</p>
        <h1 className="break-words font-display text-display text-ink">{meal.name}</h1>
        {bits.length > 0 && (
          <p className="text-small text-ink-soft">
            {bits.map((b, i) => (
              <span key={i}>
                {i > 0 && " · "}
                {b}
              </span>
            ))}
          </p>
        )}
      </div>
      <AllergyBox flags={flags} people={people} className="" />
      <NoteBoxes notes={notesFor(null, meal, people, lines)} />
      <ReadyList snap={snap} lines={lines} />
      {offlineNote && <p className="text-small text-ink-soft">No signal. This recipe is saved on this phone.</p>}
      {below}
    </div>
  );
}
