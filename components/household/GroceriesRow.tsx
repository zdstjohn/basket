"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type ReactElement } from "react";
import { ChevronRight } from "lucide-react";
import { Icon } from "@/components/ui/Icon";
import { createBrowserClient } from "@/lib/db/client";
import { listAlwaysHave, listStaples } from "@/lib/db/queries/list";
import type { Household } from "@/lib/db/rows";
import { groceriesLine } from "@/lib/list/groceries-words";

/** The way to Groceries from Household, saying what is on it now. */
export function GroceriesRow({ household }: { household: Household }): ReactElement {
  const sb = useMemo(() => createBrowserClient(), []);
  const [line, setLine] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    Promise.all([listStaples(sb, household.id), listAlwaysHave(sb, household.id)])
      .then(([staples, home]) => {
        if (alive) setLine(groceriesLine(staples.filter((s) => s.active).map((s) => s.canonical), home.length));
      })
      .catch(() => {
        // The row still opens; the screen says what went wrong.
      });
    return () => {
      alive = false;
    };
  }, [sb, household.id]);
  return (
    <Link href="/household/groceries" className="flex min-h-15 w-full items-center gap-3 border-b border-line py-2 text-left text-ink no-underline bk-press">
      <span className="min-w-0 flex-1">
        <span className="block text-item">Groceries</span>
        {/* Its line is kept while it loads, so the rows under it stay put. */}
        <span className="block min-h-[1lh] break-words text-small text-ink-soft">{line}</span>
      </span>
      <Icon icon={ChevronRight} size={20} className="shrink-0" />
    </Link>
  );
}
