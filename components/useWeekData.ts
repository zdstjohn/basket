"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createBrowserClient } from "@/lib/db/client";
import type { Household, MealRow } from "@/lib/db/rows";
import { useFirst, type First } from "@/lib/first";
import { fillFacts, mealsNeedingFacts } from "@/lib/list/facts-client";
import { fillPrep } from "@/lib/list/prep-client";
import { singleFlight } from "@/lib/list/single-flight";
import { ensureLarger } from "@/lib/photos/ensure-larger";
import { ensurePreviews } from "@/lib/photos/ensure-previews";
import { subscribeHousehold } from "@/lib/realtime";
import { rememberLinks } from "@/lib/db/queries/meals";
import { isNextWeek, nextWeekStart, thisWeekStart, weekStartOf } from "@/lib/week/pick";
import { readWeek, type WeekData } from "@/lib/week/read";
import { useWeekPick } from "./useWeekPick";
import { writesSoFar } from "@/lib/db/writes";
import { keptWeeks, useHeldWeeks } from "./week/WeekScope";

/** How long the page has been quiet before the other week is fetched, so it never competes with the one on screen. */
const AHEAD_MS = 1200;

/** How long a week that came with the page stands before it is read again, when live updates have not started by then. */
const FIRST_MS = 4000;

/** A phone on a data saver fetches nothing ahead. */
const savingData = (): boolean =>
  typeof navigator !== "undefined" && (navigator.onLine === false || (navigator as { connection?: { saveData?: boolean } }).connection?.saveData === true);

/**
 * The week the address picks (this week, or next week), kept fresh by realtime changes from either phone.
 * A screen that can switch weeks in place is keyed by the pick, so one week's data never shows under the other.
 */
export function useWeekData(household: Household, sent: First<WeekData> | null = null) {
  const pick = useWeekPick();
  const sb = useMemo(() => createBrowserClient(), []);
  const held = useHeldWeeks();
  // The week that came with the page, on the first screen of a visit. A phone draws it in the page itself.
  const first = useFirst(sent, (w) => w.week.week_start === weekStartOf(pick, household));
  const [data, setData] = useState<WeekData | null>(
    () => (held?.get(weekStartOf(pick, household)) as WeekData | undefined) ?? (first?.drawn ? first.what : null),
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

  // Everywhere else it is drawn before the first paint of the app, when the size of the screen is known.
  useLayoutEffect(() => {
    if (!first) return;
    rememberLinks([...first.what.meals.values()], first.what.photos);
    if (held) {
      held.set(first.what.week.week_start, first.what);
      keptWeeks.set(household.id, held, writesSoFar());
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one draw, before the first paint
    setData((d) => d ?? first.what);
  }, [first, held, household.id]);

  useEffect(() => {
    // Loading starts from an effect on purpose: the week depends on the phone's clock.
    // A week that came with the page is read again when live updates start, or shortly if they don't.
    const wait = first ? setTimeout(() => void load(), FIRST_MS) : void load();
    const stop = subscribeHousehold(
      household.id,
      ["week_meals", "week_sides", "meals", "people", "weeks", "households", "meal_verdicts", "basics"],
      () => {
        if (wait) clearTimeout(wait);
        setChanges((n) => n + 1);
        void load();
      },
      setLive,
    );
    return () => {
      invalidate();
      stop();
      if (wait) clearTimeout(wait);
    };
  }, [household.id, load, invalidate, first]);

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
