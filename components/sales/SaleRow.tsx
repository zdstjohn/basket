"use client";

import type { ReactElement } from "react";
import { ChevronRight } from "lucide-react";
import { Icon } from "@/components/ui/Icon";
import type { Sale } from "@/lib/domain/sales";
import { capital, priceWords } from "@/lib/sales/words";

/** One food on sale: the food and the product on the left, the price and what it usually is in a fixed column. */
export function SaleRow({ sale, onOpen }: { sale: Sale; onOpen: () => void }): ReactElement {
  const { now, usual, per } = priceWords(sale);
  const price = `${now}${per ? ` ${per}` : ""}`;
  const { name, sizeText } = sale.row;
  return (
    <button
      type="button"
      data-testid="sale-row"
      aria-label={`${capital(sale.food)}, ${price}, usually ${usual}`}
      onClick={onOpen}
      className="flex min-h-14 w-full items-center gap-2 py-2 text-left bk-press"
    >
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-body font-semibold text-ink">{capital(sale.food)}</span>
        <span className="line-clamp-2 break-words text-label text-ink-soft">
          {name}
          {sizeText ? ` · ${sizeText}` : ""}
        </span>
      </span>
      <span className="flex w-28 shrink-0 flex-col text-right">
        <span className="text-small font-semibold text-sale">{price}</span>
        <span className="text-label text-ink-soft">usually {usual}</span>
      </span>
      <Icon icon={ChevronRight} size={18} className="shrink-0 text-ink-soft" />
    </button>
  );
}
