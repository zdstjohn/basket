"use client";

import Link from "next/link";
import type { ReactElement } from "react";
import { useWeekHref } from "@/components/useWeekPick";
import { usingLine, USE_UP_COPY } from "@/lib/use-up/words";

/** Under the busy line on This week: what is being used up, and the way to Use it up. Reads the list the week already loads. */
export function UseUpLine({ foods }: { foods: string[] | null }): ReactElement | null {
  const weekHref = useWeekHref();
  if (foods === null) return null;
  const any = foods.length > 0;
  return (
    <div data-testid="use-up-line" className="mt-2 flex min-h-11 flex-wrap items-center gap-x-2">
      <p className="min-w-0 grow basis-32 text-small text-ink-soft">{any ? usingLine(foods) : USE_UP_COPY.entryAsk}</p>
      <Link
        href={weekHref("/week/use-up")}
        aria-label={any ? "Change what you’re using up" : undefined}
        className="inline-flex min-h-11 ml-auto shrink-0 items-center px-2 text-small font-semibold text-ink no-underline bk-press"
      >
        {any ? USE_UP_COPY.change : USE_UP_COPY.entryLink}
      </Link>
    </div>
  );
}
