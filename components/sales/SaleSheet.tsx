"use client";

import type { ReactElement } from "react";
import { Search } from "lucide-react";
import { FlagLines, flagsOf } from "@/components/flags/FlagLines";
import { Sheet } from "@/components/Sheet";
import { ButtonLink } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { toMeal } from "@/lib/db/queries/meals";
import type { Sale } from "@/lib/domain/sales";
import type { Person } from "@/lib/domain/types";
import type { Day } from "@/lib/domain/weeks";
import type { SaleDinner } from "@/lib/sales/dinners";
import { capital, familyWords, knowWords, priceWords, SALES_COPY, searchLabel, searchNoteFor } from "@/lib/sales/words";
import { searchHref } from "@/lib/use-up/match";
import { dayNote } from "@/lib/week/note";

/**
 * One sale food: the product, this week's price beside what it usually costs, how we know, the saved dinners that use
 * it, and a search for the next open night. There is no "+" here (ruled); dinners are added from the screen's tiles.
 * Dollars show only where the dinner's saving has a part for this food (an exact need, this ad week).
 */
export function SaleSheet({
  sale,
  dinners,
  people,
  current,
  nextNight,
  slot,
  onClose,
}: {
  sale: Sale;
  dinners: SaleDinner[];
  people: Person[];
  current: boolean;
  nextNight: Day | null;
  slot: string;
  onClose: () => void;
}): ReactElement {
  const { now, usual, per } = priceWords(sale);
  const { name, sizeText, soldBy } = sale.row;
  const detail = soldBy === "WEIGHT" ? SALES_COPY.byPound : sizeText;
  const uses = dinners.filter((d) => d.saving.foods.includes(sale.food));

  return (
    <Sheet label="On sale" title={capital(sale.food)} onClose={onClose}>
      <div className="flex flex-col gap-4 px-4 pb-6">
        <p className="break-words text-small text-ink-soft">
          {name}
          {detail ? ` · ${detail}` : ""}
        </p>

        <div className="grid grid-cols-2 gap-2">
          <div className="flex flex-col gap-1 rounded-md bg-sale-tint p-3 text-sale">
            <span className="text-small font-semibold">{current ? SALES_COPY.thisWeek : SALES_COPY.lastChecked}</span>
            <span className="break-words">
              <span className="text-title font-bold">{now}</span>
              {per ? <span className="text-small"> {per}</span> : null}
            </span>
          </div>
          <div className="flex flex-col gap-1 rounded-md bg-sunk p-3 text-ink">
            <span className="text-small font-semibold">{SALES_COPY.usually}</span>
            <span className="break-words">
              <span className="text-title font-bold">{usual}</span>
              {per ? <span className="text-small"> {per}</span> : null}
            </span>
          </div>
        </div>

        <p className="text-small text-ink-soft">{knowWords(sale)}</p>

        {uses.length > 0 && (
          <div className="flex flex-col gap-2">
            <h3 className="text-small font-semibold text-ink-soft">{SALES_COPY.yourDinners}</h3>
            <ul className="flex flex-col divide-y divide-line rounded-md border border-line bg-surface">
              {uses.map(({ row, saving }) => {
                const meal = toMeal(row);
                const part = current ? saving.parts.find((p) => p.food === sale.food) : undefined;
                const words = part ? familyWords(part) : null;
                const note = dayNote(meal, people, null, row.source_url);
                return (
                  <li key={row.id} data-testid="sale-sheet-dinner" className="flex flex-col gap-0.5 p-3">
                    <span data-testid="sale-sheet-name" className="break-words text-body font-semibold text-ink">
                      {row.name}
                    </span>
                    {words && (
                      <span className="break-words text-label text-sale">
                        {words.strong && (
                          <>
                            <strong className="font-semibold">{words.strong}</strong>
                            {" · "}
                          </>
                        )}
                        {words.rest}
                      </span>
                    )}
                    {note && <span className="break-words text-label text-ink-soft">{note}</span>}
                    <FlagLines flags={flagsOf(meal, people)} people={people} />
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {nextNight && (
          <div className="flex flex-col gap-2">
            <ButtonLink variant="ghost" href={searchHref({ day: nextNight, slot, foods: [sale.food] })}>
              <Icon icon={Search} size={18} />
              {searchLabel(sale.food)}
            </ButtonLink>
            <p className="text-small text-ink-soft">{searchNoteFor(nextNight)}</p>
          </div>
        )}
      </div>
    </Sheet>
  );
}
