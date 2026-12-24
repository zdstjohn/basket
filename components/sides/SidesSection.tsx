"use client";

import { useMemo, type ReactElement, type Ref } from "react";
import { Plus, X } from "lucide-react";
import { FlagLines } from "@/components/flags/FlagLines";
import { IconButton } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Photo } from "@/components/ui/Photo";
import { clockAt, planFrom, tasksOf } from "@/lib/cook/together";
import { toFacts, toMeal } from "@/lib/db/queries/meals";
import type { MealRow } from "@/lib/db/rows";
import { mealFlags } from "@/lib/domain/flags";
import { MAX_SIDES, type Side } from "@/lib/domain/sides";
import type { Person } from "@/lib/domain/types";
import { ghostButton } from "@/lib/ui";
import { formatMinutes } from "@/lib/week/format";

const COUNT = ["", "it is", "both are", "all three are", "all four are"];

/** On a dinner's page: what goes beside it, and when to start so it all lands together. */
export function SidesSection({
  dinner,
  sides,
  photos,
  people,
  dinnerTime,
  disabled,
  addRef,
  onAdd,
  onRemove,
}: {
  dinner: MealRow;
  sides: { side: Side; meal: MealRow }[];
  photos: Record<string, string | null>;
  people: Person[];
  /** "HH:MM" */
  dinnerTime: string;
  disabled: boolean;
  addRef?: Ref<HTMLButtonElement>;
  onAdd: () => void;
  onRemove: (side: Side) => void;
}): ReactElement {
  const start = useMemo(() => {
    if (sides.length === 0) return null;
    const dishes = [dinner, ...sides.map((s) => s.meal)].map((m, i) => {
      const f = toFacts(m);
      return tasksOf({ id: m.id, name: m.name, steps: f.steps, totalMinutes: f.totalMinutes }, i);
    });
    const [h, m] = dinnerTime.split(":").map(Number);
    // A day in the middle of the clock's life, so a slow cooker's morning start is not cut off at midnight.
    const target = 1440 + h * 60 + m;
    const p = planFrom({ dishes, done: [], target, now: 0 });
    return p.tasks.length > 0 ? { at: clockAt(p.tasks[0].start, "UTC"), dinner: clockAt(p.dinner, "UTC") } : null;
  }, [dinner, sides, dinnerTime]);

  return (
    <section aria-label="On the side" data-testid="sides" className="flex flex-col">
      <h3 className="font-display text-title text-ink">On the side</h3>
      {sides.length > 0 && (
        <ul className="divide-y divide-line border-b border-line">
          {sides.map(({ side, meal }) => (
            <li key={side.id} className="flex items-center gap-3 py-2">
              <Photo src={photos[meal.id] ?? null} name={meal.name} crop="thumb" preview={meal.photo_preview} width={meal.photo_width} className="w-[76px] shrink-0 aspect-[4/3]! rounded-sm" />
              <div className="min-w-0 flex-1">
                <p className="break-words font-display text-dish text-ink">{meal.name}</p>
                {meal.total_minutes !== null && <p className="text-small text-ink-soft">{formatMinutes(meal.total_minutes)}</p>}
                <FlagLines flags={people.length === 0 ? [] : mealFlags(toMeal(meal), people)} people={people} />
              </div>
              <IconButton icon={X} size={22} label={`Take off ${meal.name}`} disabled={disabled} onClick={() => onRemove(side)} className="-mr-2.5" />
            </li>
          ))}
        </ul>
      )}
      {sides.length < MAX_SIDES && (
        <button ref={addRef} type="button" disabled={disabled} onClick={onAdd} className={`${ghostButton} mt-3 self-start`}>
          <Icon icon={Plus} size={18} />
          Add a side
        </button>
      )}
      {start && (
        <div className="mt-3 text-small">
          <p data-testid="sides-start" className="font-semibold text-ink">
            Start at {start.at}, and {COUNT[sides.length + 1]} ready at {start.dinner}.
          </p>
          <p className="text-ink-soft">Start cooking opens the timeline.</p>
        </div>
      )}
    </section>
  );
}
