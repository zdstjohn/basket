"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useLayoutEffect, useRef } from "react";
import { useShownWeek } from "@/components/useWeekPick";
import { glideLine, leave, turning } from "@/lib/motion/week-turn";
import { formatWeekRange } from "@/lib/week/format";
import { nextWeekStart, thisWeekStart, type WeekClock } from "@/lib/week/pick";

/**
 * This week and Next week, as two headings to tap. Each is a real link; a plain tap only changes the address, so the
 * screen swaps in place with nothing to wait for.
 */
export function WeekSwitch({ household, as: Heading = "span", big = false }: {
  household: WeekClock;
  /** The page's own heading when it has no other title. */
  as?: "h1" | "span";
  /** The Week page on a laptop, where the two words are its masthead. */
  big?: boolean;
}) {
  const pathname = usePathname();
  const params = useSearchParams();
  const { next } = useShownWeek(household);
  const weeks = [
    { label: "This week", start: thisWeekStart(household), pick: null, on: !next },
    { label: "Next week", start: nextWeekStart(household), pick: nextWeekStart(household), on: next },
  ];
  const hrefFor = (pick: string | null) => {
    const q = new URLSearchParams(params?.toString() ?? "");
    if (pick) q.set("week", pick);
    else q.delete("week");
    const s = q.toString();
    return s ? `${pathname}?${s}` : pathname;
  };
  // The screen starts afresh with the week, so the line under the chosen one glides over from the other as it appears.
  const group = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (turning()) glideLine(group.current);
  }, []);
  return (
    <div ref={group} role="group" aria-label="Which week" data-testid="week-switch" className={`flex flex-wrap ${big ? "gap-x-6" : "gap-x-4"}`}>
      {weeks.map(({ label, start, pick, on }) => {
        const Word = on ? Heading : "span";
        return (
          <Link
            key={label}
            href={hrefFor(pick)}
            replace
            scroll={false}
            prefetch={false}
            aria-current={on ? "true" : undefined}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
              e.preventDefault();
              if (on) return;
              leave(pick ? 1 : -1);
              window.history.replaceState(null, "", hrefFor(pick));
            }}
            className={`relative flex min-h-11 flex-col justify-center border-b-[2.5px] border-b-transparent pb-1 no-underline bk-press ${on ? "text-accent" : "text-ink-soft"}`}
          >
            <Word className={`block whitespace-nowrap font-display ${big ? "text-masthead" : "text-week"}`}>{label}</Word>
            <span data-testid={on ? "week-range" : undefined} className="block whitespace-nowrap text-label">
              {formatWeekRange(start)}
            </span>
            {on && <span aria-hidden="true" data-week-line className="absolute inset-x-0 -bottom-[2.5px] h-[2.5px] origin-left bg-accent" />}
          </Link>
        );
      })}
    </div>
  );
}
