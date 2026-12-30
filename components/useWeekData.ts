"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createBrowserClient } from "@/lib/db/client";
import { listBasics } from "@/lib/db/queries/basics";
import { listPeople } from "@/lib/db/queries/household";
import { mealPhotoSrcs } from "@/lib/db/queries/meals";
import { getOrCreateWeek, readWeekCount, readWeekPlan } from "@/lib/db/queries/weeks";
import type { Household, MealRow, Week, WeekMeal } from "@/lib/db/rows";
import type { Basic } from "@/lib/domain/basics";
import { cleanDays } from "@/lib/domain/busy";
import type { Side } from "@/lib/domain/sides";
import type { Person } from "@/lib/domain/types";
import type { Day } from "@/lib/domain/weeks";
import { fillFacts, mealsNeedingFacts } from "@/lib/list/facts-client";
import { fillPrep } from "@/lib/list/prep-client";
import { singleFlight } from "@/lib/list/single-flight";
import { ensureLarger } from "@/lib/photos/ensure-larger";
import { ensurePreviews } from "@/lib/photos/ensure-previews";
import { subscribeHousehold } from "@/lib/realtime";
import { previousWeekStart } from "@/lib/week/format";
import { isNextWeek, nextWeekStart, thisWeekStart, weekStartOf } from "@/lib/week/pick";
import { useWeekPick } from "./useWeekPick";
import { writesSoFar } from "@/lib/db/writes";
import { keptWeeks, useHeldWeeks } from "./week/WeekScope";

export interface WeekData {
  week: Week;
  weekMeals: WeekMeal[];
  /** The dinners' meals and their sides' meals. */
  meals: Map<string, MealRow>;
  /** What goes beside each dinner (sidesFor). */
  sides: Side[];
  photos: Record<string, string | null>;
  people: Person[];
  /** Dinners planned the week before the one shown (the Repeat button needs at least one). */
  lastWeek: { id: string; count: number } | null;
  /** Busy nights: `every` is the household's list (read fresh), `thisWeek` is this week's own. */
  busy: { every: Day[]; thisWeek: Day[] };
  /** The usual breakfasts and lunchboxes; empty when they could not be read (the card is then simply absent). */
  basics: Basic[];
  /** This week's days with no school. */
  daysOff: Day[];
}

/** Everything a week's page shows, read at once. A brand-new week is made only when it is the one on screen (`make`); otherwise it is null. */
async function readWeek(sb: ReturnType<typeof createBrowserClient>, householdId: string, weekStart: string, make: boolean): Promise<{ read: WeekData; meals: MealRow[] } | null> {
  // Everything is read at once (Dec 18 speed pass: this was five trips one after another). The week comes with
  // its dinners and their meals in one read; only a brand-new week needs a second trip, to create it.
  const basicsRead = listBasics(sb, householdId).catch((): Basic[] => []); // caught on its own: never blanks the week
  const [people, plan, prev, hh] = await Promise.all([
    listPeople(sb, householdId),
    readWeekPlan(sb, householdId, weekStart),
    readWeekCount(sb, householdId, previousWeekStart(weekStart)),
    // The household prop is as old as the page, so the list is read here.
    sb.from("households").select("busy_days").eq("id", householdId).single(),
  ]);
  if (hh.error) throw new Error(hh.error.message);
  if (!plan && !make) return null;
  const { week, weekMeals, meals, sides } = plan ?? { week: await getOrCreateWeek(sb, householdId, weekStart), weekMeals: [], meals: [], sides: [] };
  const [basics, photos] = await Promise.all([basicsRead, mealPhotoSrcs(sb, meals)]);
  return {
    meals,
    read: {
      week,
      weekMeals,
      meals: new Map(meals.map((m) => [m.id, m])),
      sides,
      photos,
      people,
      lastWeek: prev,
      busy: { every: cleanDays(hh.data?.busy_days), thisWeek: cleanDays(week.busy_days) },
      basics,
      daysOff: cleanDays(week.days_off),
    },
  };
}

/** How long the page has been quiet before the other week is fetched, so it never competes with the one on screen. */
const AHEAD_MS = 1200;

/** A phone on a data saver fetches nothing ahead. */
const savingData = (): boolean =>
  typeof navigator !== "undefined" && (navigator.onLine === false || (navigator as { connection?: { saveData?: boolean } }).connection?.saveData === true);

/**
 * The week the address picks (this week, or next week), kept fresh by realtime changes from either phone.
 * A screen that can switch weeks in place is keyed by the pick, so one week's data never shows under the other.
 */
export function useWeekData(household: Household) {
  const pick = useWeekPick();
  const sb = useMemo(() => createBrowserClient(), []);
  const held = useHeldWeeks();
  const [data, setData] = useState<WeekData | null>(
    () => (held?.get(weekStartOf(pick, household)) as WeekData | undefined) ?? null,
  );
  const [error, setError] = useState(false);
  const [live, setLive] = useState(false);
  // Goes up each time the subscription fires, so things that load beside the week (the dinner card) can follow it.
  const [changes, setChanges] = useState(0);
  const latest = useRef(0);
  const invalidate = useCallback(() => {
    latest.current++;
  }, []);

  const loadOnce = useCallback(async () => {
    const run = ++latest.current;
    let shown: MealRow[] | null = null;
    const before = writesSoFar();
    try {
      const weekStart = weekStartOf(pick, { week_start: household.week_start, time_zone: household.time_zone });
      const got = (await readWeek(sb, household.id, weekStart, true))!;
      if (run !== latest.current) return;
      const { read, meals } = got;
      if (held) {
        held.set(weekStart, read);
        keptWeeks.set(household.id, held, before);
      }
      setData(read);
      setError(false);
      // Outside this try: they never throw and are never awaited.
      setTimeout(() => (ensurePreviews(meals), ensureLarger(meals)), 0);
      shown = meals;
    } catch {
      if (run === latest.current) setError(true);
    }
    // Outside the try and not awaited, so a failed backfill can never blank the week. Realtime brings in what it writes.
    if (shown) void fillFacts(mealsNeedingFacts(shown));
    if (shown) void fillPrep(sb, shown);
  }, [sb, household.id, household.week_start, household.time_zone, pick, held]);
  // One load at a time: a call while one is out joins it, and it repeats once at the end.
  const [flight] = useState(() => singleFlight());
  const load = useCallback(() => flight.run(loadOnce), [flight, loadOnce]);

  useEffect(() => {
    // Loading starts from an effect on purpose: the week depends on the phone's clock.
    void load();
    const stop = subscribeHousehold(
      household.id,
      ["week_meals", "week_sides", "meals", "people", "weeks", "households", "meal_verdicts", "basics"],
      () => {
        setChanges((n) => n + 1);
        void load();
      },
      setLive,
    );
    return () => {
      invalidate();
      stop();
    };
  }, [household.id, load, invalidate]);

  // Once this week is on screen and the page is quiet, the other week is read too, so turning to it shows it at once.
  // Read again after a change from either phone (`changes`); it never makes a week that does not exist yet.
  const here = data !== null;
  const [ahead, setAhead] = useState(0);
  useEffect(() => {
    if (!here || !held || savingData()) return;
    const clock = { week_start: household.week_start, time_zone: household.time_zone };
    const other = isNextWeek(weekStartOf(pick, clock), clock) ? thisWeekStart(clock) : nextWeekStart(clock);
    // Turned back and forth, the other week was on screen a moment ago: only a change makes it worth reading again.
    if (changes === 0 && held.has(other)) return;
    let alive = true;
    const t = setTimeout(() => {
      readWeek(sb, household.id, other, false)
        .then((got) => {
          if (!alive || !got) return;
          held.set(other, got.read);
          setAhead((n) => n + 1);
        })
        .catch(() => {});
    }, AHEAD_MS);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [here, held, sb, household.id, household.week_start, household.time_zone, pick, changes]);

  return { sb, data, error, live, changes, ahead, reload: load };
}
