"use client";

import { TriangleAlert } from "lucide-react";
import { useState } from "react";
import { OwnFoodForm } from "@/components/basics/OwnFoodForm";
import { PickFlagLines } from "@/components/basics/PickFlagLines";
import { Icon } from "@/components/ui/Icon";
import type { BasicSlot, Pick, PickKind } from "@/lib/domain/basics";
import type { Person } from "@/lib/domain/types";
import { ghostButton } from "@/lib/ui";
import { OWN, pickAllergyLines } from "@/lib/week/basics-copy";

/**
 * One group of picks as chips. A chip with an allergy line is marked but never blocked or swapped. The last chip adds
 * your own food; an own pick that is un-picked stays offered until the sheet closes.
 */
export function PickChips({
  label,
  kind,
  slot,
  options,
  value,
  who,
  people,
  disabled,
  onChange,
}: {
  label: string;
  kind: PickKind;
  slot: BasicSlot;
  options: Pick[];
  value: Pick[];
  who: Person[];
  people: Person[];
  disabled: boolean;
  onChange: (v: Pick[]) => void;
}) {
  const [added, setAdded] = useState<Pick[]>([]);
  const [adding, setAdding] = useState(false);

  const shown = [...options, ...added.filter((a) => !options.some((o) => o.key === a.key))];
  const chosen = (p: Pick): boolean => value.some((v) => v.key === p.key);
  const warned = (p: Pick): boolean => pickAllergyLines(p, who, people).some((l) => l.kind === "allergy");

  function toggle(p: Pick) {
    onChange(chosen(p) ? value.filter((v) => v.key !== p.key) : [...value, p]);
  }

  function addOwn(p: Pick) {
    setAdded((a) => (a.some((x) => x.key === p.key) ? a : [...a, p]));
    if (!chosen(p)) onChange([...value, options.find((o) => o.key === p.key) ?? p]);
    setAdding(false);
  }

  const lines = value.flatMap((p) => pickAllergyLines(p, who, people));

  return (
    <div className="flex flex-col gap-2">
      <p className="text-small font-semibold text-ink">{label}</p>
      <div role="group" aria-label={label} className="flex flex-wrap gap-2">
        {shown.map((p) => {
          const on = chosen(p);
          const flag = warned(p);
          return (
            <button
              key={p.key}
              type="button"
              aria-pressed={on}
              aria-label={flag ? `${p.name}, allergy warning` : undefined}
              disabled={disabled}
              onClick={() => toggle(p)}
              className={`inline-flex min-h-11 items-center gap-2 rounded-md px-3 py-2 text-left text-small ${
                on ? "border border-ink bg-ink font-semibold text-ground" : (flag ? ghostButton.replace("border-line-strong", "border-error") : ghostButton)
              }`}
            >
              {flag && <Icon icon={TriangleAlert} size={18} />}
              {p.name}
            </button>
          );
        })}
        {!adding && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => setAdding(true)}
            className="inline-flex min-h-11 items-center rounded-md border-[1.5px] border-dashed border-line-strong px-3 py-2 text-left text-small font-semibold text-ink"
          >
            {OWN}
          </button>
        )}
      </div>
      {adding && <OwnFoodForm kind={kind} slot={slot} onAdd={addOwn} onCancel={() => setAdding(false)} />}
      <PickFlagLines lines={lines} />
    </div>
  );
}
