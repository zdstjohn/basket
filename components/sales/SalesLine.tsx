"use client";

import Link from "next/link";
import type { ReactElement } from "react";
import { useStoreSetup } from "@/components/StoreSetup";
import type { Household } from "@/lib/db/rows";
import type { Person } from "@/lib/domain/types";
import { krogerStore } from "@/lib/kroger/banner";
import { headlineSales } from "@/lib/sales/dinners";
import { salesLine, SALES_COPY } from "@/lib/sales/words";
import { useStoreSales } from "./useStoreSales";

/**
 * Under Use it up on This week: one line, only when something is really on sale this ad week (headline sales of the
 * household's kind, allergen foods last). Anything else (loading, no store, no prices, a failed read) shows nothing:
 * the week never waits on or errors for the sales.
 */
export function SalesLine({ household, people }: { household: Household; people: Person[] | null }): ReactElement | null {
  const view = useStoreSales(household, people);
  const { cartChains } = useStoreSetup();
  if (view.state !== "ready" || !view.current) return null;
  const text = salesLine(headlineSales(view.sales), krogerStore(household.kroger_location_name, cartChains).name);
  if (!text) return null;
  return (
    <div data-testid="sales-line" className="mt-2 flex min-h-11 flex-wrap items-center gap-x-2">
      <p className="min-w-0 grow basis-32 text-small text-ink-soft">{text}</p>
      <Link
        href="/week/sales"
        aria-label={SALES_COPY.seeLabel}
        className="inline-flex min-h-11 min-w-11 ml-auto shrink-0 items-center justify-center px-2 text-small font-semibold text-ink no-underline bk-press"
      >
        {SALES_COPY.see}
      </Link>
    </div>
  );
}
