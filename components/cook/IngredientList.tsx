import type { ReactElement } from "react";
import { Qty } from "@/components/ui/Qty";
import { COOK_COPY, kitchenQty, type CookLine } from "@/lib/cook/lines";
import { isVague } from "@/lib/domain/units";

/** One row per line: the amount, the name, and a small line with the note, who it is for, and "in all". */
export function IngredientList({ lines, inAll }: { lines: CookLine[]; inAll?: ReadonlySet<string> }): ReactElement {
  return (
    <ul className="flex flex-col divide-y divide-line">
      {lines.map((line, i) => {
        const small = [
          line.note ?? null,
          line.forWhom ? `for ${line.forWhom}` : null,
          inAll?.has(line.canonical) && line.kind === "recipe" ? COOK_COPY.inAll : null,
        ].filter((s): s is string => s !== null);
        return (
          <li key={`${line.canonical}-${i}`} className="flex min-h-11 flex-col justify-center py-2">
            <p className="text-heading text-ink">
              <span className="font-semibold">
                {isVague(line.qty) ? line.qty.countUnit : <Qty q={line.asWritten ? line.qty : kitchenQty(line.qty)} />}
              </span>{" "}
              <span className="font-normal">{line.canonical}</span>
            </p>
            {small.length > 0 && <p className="text-small text-ink-soft">{small.join(" · ")}</p>}
          </li>
        );
      })}
    </ul>
  );
}
