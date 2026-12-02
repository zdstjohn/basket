import type { ReactElement, ReactNode } from "react";
import { ExternalLink } from "lucide-react";
import { AllergyBox } from "@/components/flags/AllergyBox";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { ReadyList } from "./GetReady";
import { NoteBoxes } from "./NoteBoxes";
import { notesFor, type CookLine } from "@/lib/cook/lines";
import type { CookSnapshot } from "@/lib/cook/store";
import { mealFlags } from "@/lib/domain/flags";
import { ghostButton } from "@/lib/ui";

/** A meal with no steps: where to find them, the amounts and timers, and a way to add them. */
export function NoSteps({
  snap,
  lines,
  top,
  strip,
  footer,
  screenOn,
  timerRunning,
  onSetTimer,
  onAdd,
}: {
  snap: CookSnapshot;
  lines: CookLine[];
  /** The top bar with any finished timer under it. */
  top: ReactNode;
  /** The timer pills. */
  strip: ReactNode;
  /** The bottom bar with Done cooking. */
  footer: ReactNode;
  /** "cant" when this phone may dim the screen anyway. */
  screenOn: "on" | "cant";
  timerRunning: boolean;
  onSetTimer: () => void;
  onAdd: () => void;
}): ReactElement {
  const { meal, people, sourceUrl, sourceName } = snap;
  const flags = people.length === 0 ? [] : mealFlags(meal, people);
  const where = sourceUrl ? (sourceName ?? "the site") : null;
  const ending = screenOn === "cant" ? "." : ", and the screen stays on.";
  return (
    <>
      {top}
      {strip}
      <div className="flex flex-1 flex-col gap-4 bk-gutter pt-4 pb-6">
        <div className="flex flex-col gap-2">
          <h1 className="font-display text-title text-ink">{where ? "We don’t have the steps for this one" : "This one has no steps yet"}</h1>
          <p className="text-body text-ink">
            {where ? `Follow them on ${where}. Your amounts and timers stay here${ending}` : `Your amounts and timers are here${ending}`}
          </p>
        </div>
        {sourceUrl && where && (
          <>
            <a href={sourceUrl} target="_blank" rel="noopener noreferrer" className={`${ghostButton} self-start`}>
              Open the recipe on {where}
              <Icon icon={ExternalLink} size={18} />
            </a>
            <p className={`text-small text-ink-soft ${timerRunning ? "font-semibold" : ""}`}>
              Timers only ring while Basket is on screen. Come back here before one ends.
            </p>
          </>
        )}
        <Button variant="ghost" className="self-start" onClick={onSetTimer}>
          Set a timer
        </Button>
        <AllergyBox flags={flags} people={people} className="" />
        <NoteBoxes notes={notesFor(null, meal, people, lines)} />
        <ReadyList snap={snap} lines={lines} />
        <div className="flex flex-col items-start gap-2">
          <Button variant="ghost" onClick={onAdd}>
            Add the steps yourself
          </Button>
          <p className="text-small text-ink-soft">Paste them in once and they’ll show one at a time.</p>
        </div>
      </div>
      {footer}
    </>
  );
}
