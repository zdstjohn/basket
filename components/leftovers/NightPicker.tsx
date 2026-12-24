"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ArrowLeft, Check } from "lucide-react";
import { useSayWeek } from "@/components/week/WeekScope";
import { AllergyBox } from "@/components/flags/AllergyBox";
import { Button, IconButton } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { RadioRows } from "@/components/ui/RadioRows";
import { ErrorBanner } from "@/components/ui/states";
import type { Flag } from "@/lib/domain/flags";
import type { NightChoice } from "@/lib/domain/leftovers";
import type { Person } from "@/lib/domain/types";
import type { Day } from "@/lib/domain/weeks";
import { dayName } from "@/lib/week/format";
import { BEST_WITHIN, choiceSub, lastNightLine, pickerIntro, tintLines } from "@/lib/week/leftover-copy";

/** The radio value of "No set night" (a day is never this). */
const NONE = "none";
type Choice = Day | typeof NONE;

/**
 * Which night the leftovers are eaten. Content for a sheet, not a sheet itself: the dialog stays the caller's,
 * so only one modal is ever open.
 */
export function NightPicker({
  mode,
  mealName,
  cookDay,
  choices,
  takenNames,
  swapLine,
  flags = [],
  people = [],
  initial,
  busy,
  error,
  showUsual,
  onConfirm,
  onUsual,
  onBack,
}: {
  mode: "cook" | "move";
  mealName: string;
  cookDay: Day;
  choices: NightChoice[];
  takenNames: Record<string, string>;
  swapLine: string | null;
  /** The meal's flags: an allergy among them shows the allergy box, read-only, above the main button. */
  flags?: Flag[];
  people?: Person[];
  initial: Day | null;
  busy: boolean;
  error: string | null;
  showUsual: boolean;
  onConfirm: (day: Day | null) => void;
  onUsual: () => void;
  onBack: () => void;
}) {
  const sayWeek = useSayWeek();
  const [picked, setPicked] = useState<{ day: Day | null }>({ day: initial });
  const heading = useRef<HTMLHeadingElement>(null);
  const groupLabel = useId();
  // Focus follows the view: the picker opens on its heading.
  useEffect(() => heading.current?.focus(), []);
  // A night that was free when the picker opened may have been taken since (the rows are rebuilt from fresh data).
  // Say so instead of quietly moving the choice.
  const takenNow = picked.day !== null && !choices.some((c) => c.day === picked.day && c.taken === null);
  const selected = picked.day;
  const message = error ?? (takenNow && picked.day ? `${dayName(picked.day)} was just taken. Pick another night.` : null);
  const intro = pickerIntro(mode, mealName, cookDay);

  const options: { value: Choice; label: string; detail: string; disabled?: boolean }[] = [
    ...choices.map((c) => ({
      value: c.day,
      label: dayName(c.day),
      detail: choiceSub(c, c.taken ? (takenNames[c.day] ?? null) : null),
      disabled: c.taken !== null,
    })),
    { value: NONE, label: "No set night", detail: "For lunches, or whenever" },
  ];

  return (
    <div data-testid="night-picker" className="flex flex-col gap-4 pb-6">
      <div className="flex items-start gap-1 pl-2 pr-4">
        <IconButton icon={ArrowLeft} label="Back" onClick={onBack} />
        <div className="min-w-0 flex-1 pt-2">
          <h2 ref={heading} tabIndex={-1} className="break-words font-display text-title text-ink outline-none">
            {intro.title}
          </h2>
          <p className="mt-1 break-words text-small text-ink-soft">{intro.sub}</p>
        </div>
      </div>

      <div className="flex flex-col gap-2 px-4">
        <p id={groupLabel} className="text-small font-semibold text-ink">
          Eat the leftovers on
        </p>
        {choices.length === 0 && <p className="text-small text-ink">{sayWeek(lastNightLine(cookDay))}</p>}
        <RadioRows<Choice>
          label="Eat the leftovers on"
          labelledBy={groupLabel}
          name="leftover-night"
          options={options}
          value={selected ?? NONE}
          onChange={(v) => setPicked({ day: v === NONE ? null : v })}
        />
      </div>

      <div className="flex flex-col gap-3 px-4">
        {mode === "cook" && !takenNow && (
          <div className="flex flex-col gap-1 rounded-md bg-sunk p-3 text-small text-ink">
            {tintLines(selected, swapLine).map((line) => (
              <p key={line} className="flex gap-2">
                <Icon icon={Check} size={18} />
                <span className="min-w-0">{line}</span>
              </p>
            ))}
          </div>
        )}
        {message && <ErrorBanner message={message} />}
        <p className="text-small text-ink-soft">{BEST_WITHIN}</p>
        {/* No extra gate: the dinner is already planned, and cooking double only makes more of it. */}
        <AllergyBox flags={flags} people={people} className="" />
        <Button variant="main" busy={busy} disabled={takenNow} onClick={() => onConfirm(selected)}>
          {intro.action}
        </Button>
        {showUsual && (
          <Button variant="ghost" busy={busy} onClick={onUsual}>
            Back to the usual amount
          </Button>
        )}
      </div>
    </div>
  );
}
