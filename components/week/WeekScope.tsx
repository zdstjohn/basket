"use client";

import { createContext, Fragment, useCallback, useContext, useState, type ReactNode } from "react";
import { useShownWeek, useWeekPick } from "@/components/useWeekPick";
import { kept } from "@/lib/kept";
import { sayWeek, type WeekClock } from "@/lib/week/pick";

interface Scope {
  /** Next week is on screen. */
  next: boolean;
  /** What each week last showed, by its first date, so going back and forth never blanks the page. */
  held: Map<string, unknown>;
}

/** The weeks last on screen, so the Week tab opens on what it showed a moment ago. */
export const keptWeeks = kept<Map<string, unknown>>();

const ScopeContext = createContext<Scope | null>(null);

/**
 * Around every screen that can show next week. It tells the screen's words and sheets which week they are about, and
 * starts the screen afresh when the week changes, so a sheet or a half-made change never carries over to the other week.
 */
export function WeekScope({ household, children }: { household: WeekClock & { id: string }; children: ReactNode }) {
  const pick = useWeekPick();
  const { next } = useShownWeek(household);
  const [held] = useState(() => keptWeeks.get(household.id) ?? new Map<string, unknown>());
  return (
    <ScopeContext.Provider value={{ next, held }}>
      <Fragment key={pick ?? "this"}>{children}</Fragment>
    </ScopeContext.Provider>
  );
}

/** True while next week is on screen; false on a screen outside a WeekScope. */
export const useNextWeek = (): boolean => useContext(ScopeContext)?.next ?? false;

/** The weeks this visit has already shown; null outside a WeekScope. */
export const useHeldWeeks = (): Map<string, unknown> | null => useContext(ScopeContext)?.held ?? null;

/** Says a sentence written for this week about the week on screen. */
export function useSayWeek(): (text: string) => string {
  const next = useNextWeek();
  return useCallback((text: string) => sayWeek(text, next), [next]);
}
