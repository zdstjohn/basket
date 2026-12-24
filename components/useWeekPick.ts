"use client";

import { useCallback } from "react";
import { useSearchParams } from "next/navigation";
import { isNextWeek, parsePick, weekStartOf, withWeek, type WeekClock } from "@/lib/week/pick";

/** The week the address picks (next week's first date), or null for this week. Read it with `weekStartOf`. */
export function useWeekPick(): string | null {
  return parsePick(useSearchParams()?.get("week"));
}

/** Builds links that stay on the picked week. */
export function useWeekHref(): (href: string) => string {
  const pick = useWeekPick();
  return useCallback((href: string) => withWeek(href, pick), [pick]);
}

/** The week on screen, worked out from the address and the phone's clock. */
export function useShownWeek(household: WeekClock): { weekStart: string; next: boolean } {
  const weekStart = weekStartOf(useWeekPick(), household);
  return { weekStart, next: isNextWeek(weekStart, household) };
}
