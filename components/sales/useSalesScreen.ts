"use client";

// On sale this week: thin wiring. The week comes from useWeekData; the saved dinners are read as Use it up reads them;
// the sales come from the one sales read (useStoreSales). The only write is "+", through planDinner. The list is never
// mounted here, so this screen makes no Kroger or AI requests.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useWeekData } from "@/components/useWeekData";
import { listAlwaysHave } from "@/lib/db/queries/list";
import { mealPhotoSrcs } from "@/lib/db/queries/meals";
import { listPlanMeals } from "@/lib/db/queries/plan";
import { listUseUp } from "@/lib/db/queries/use-up";
import { listDinnerDates, listVerdicts } from "@/lib/db/queries/verdicts";
import type { Household, MealRow } from "@/lib/db/rows";
import type { Person } from "@/lib/domain/types";
import type { Dinner, Verdict } from "@/lib/domain/verdicts";
import { daysOfWeek, todayIn, type Day } from "@/lib/domain/weeks";
import { singleFlight } from "@/lib/list/single-flight";
import { headlineSales, saleDinners, type SaleDinner, type Skip } from "@/lib/sales/dinners";
import type { SalesView } from "@/lib/sales/view";
import { planDinner, type PlanShow } from "@/lib/use-up/actions";
import { nextOpen } from "@/lib/use-up/add";
import { USE_UP_COPY } from "@/lib/use-up/words";
import { useStoreSales } from "./useStoreSales";

export interface SalesScreenData {
  view: SalesView & { reload(): void };
  /** null while the saved dinners (or what the household skips) are still being read. */
  dinners: SaleDinner[] | null;
  photos: Record<string, string | null>;
  people: Person[];
  verdicts: Verdict[];
  dinnerDates: Dinner[];
  today: string;
  slot: string;
  nextNight: Day | null;
  everyNightPlanned: boolean;
  locationName: string | null;
  /** The saved dinners, or the week they are planned into, could not be read (the sales may still show). */
  dinnersFailed?: boolean;
  plan(row: MealRow, acknowledged?: string): Promise<PlanShow>;
}

interface Pool {
  rows: MealRow[];
  verdicts: Verdict[];
  dinners: Dinner[];
  photos: Record<string, string | null>;
}

export function useSalesScreen(household: Household): SalesScreenData {
  const { sb, data, error: weekError, changes, reload: reloadWeek } = useWeekData(household);
  const slot = household.slots?.[0] ?? "dinner";
  const days = useMemo(() => daysOfWeek(household.week_start as Day), [household.week_start]);
  const today = todayIn(household.time_zone);
  const weekId = data?.week.id ?? null;
  const people = data?.people ?? null;
  const sales = useStoreSales(household, people);

  // ---------------------------------------------------------------------------------------------------------------
  // The pool: saved dinners, how they went and their photos, read as Use it up reads them.
  const [pool, setPool] = useState<Pool | null>(null);
  const [poolFailed, setPoolFailed] = useState(false);
  const [flight] = useState(() => singleFlight());
  const readPool = useCallback(
    () =>
      flight.run(async () => {
        try {
          const [rows, verdicts, dinners] = await Promise.all([
            listPlanMeals(sb, household.id),
            listVerdicts(sb, household.id),
            listDinnerDates(sb, household.id, { slot }),
          ]);
          const photos = await mealPhotoSrcs(sb, rows);
          setPool({ rows, verdicts, dinners, photos });
          setPoolFailed(false);
        } catch {
          setPoolFailed(true);
        }
      }),
    [flight, sb, household.id, slot, setPool, setPoolFailed],
  );
  useEffect(() => {
    void readPool();
  }, [readPool]);
  const seenChanges = useRef(changes);
  useEffect(() => {
    if (changes === seenChanges.current) return;
    seenChanges.current = changes;
    void readPool();
  }, [changes, readPool]);

  // ---------------------------------------------------------------------------------------------------------------
  // What the household doesn't buy this week. A failed read of either gives [].
  const [skip, setSkip] = useState<{ weekId: string; skip: Skip } | null>(null);
  useEffect(() => {
    if (!weekId) return;
    let alive = true;
    void Promise.all([
      listAlwaysHave(sb, household.id).catch(() => [] as string[]),
      listUseUp(sb, weekId).catch(() => [] as string[]),
    ]).then(([alwaysHave, useUp]) => {
      if (alive) setSkip({ weekId, skip: { alwaysHave, useUp } });
    });
    return () => {
      alive = false;
    };
  }, [sb, household.id, weekId, changes]);

  // ---------------------------------------------------------------------------------------------------------------
  const heldSkip = skip && skip.weekId === weekId ? skip.skip : null;
  const { state: salesState, sales: saleList, current, offline, reload: salesReload } = sales;
  const dinners = useMemo(() => {
    if (salesState !== "ready" || !pool || !heldSkip || !people) return null;
    return saleDinners(pool.rows, people, headlineSales(saleList), heldSkip, pool.verdicts, current);
  }, [salesState, saleList, current, pool, heldSkip, people]);

  const nextNight = data
    ? nextOpen({ days, weekStart: data.week.week_start, today, weekMeals: data.weekMeals, slot })
    : null;
  const everyNightPlanned = data ? days.every((d) => data.weekMeals.some((w) => w.day === d && w.slot === slot)) : false;

  // ---------------------------------------------------------------------------------------------------------------
  // "+" reads the latest of everything, never a value from an older render.
  const latest = useRef({ data, offline });
  useLayoutEffect(() => {
    latest.current = { data, offline };
  });
  // The last warning shown, with the dinner it was shown for: a key only ever acknowledges that dinner.
  const shownWarning = useRef<{ mealId: string; key: string } | null>(null);
  const plan = useCallback(
    async (row: MealRow, acknowledged?: string): Promise<PlanShow> => {
      const { data: d, offline: off } = latest.current;
      if (!d) return { say: USE_UP_COPY.offline };
      const w = shownWarning.current;
      const ack = acknowledged !== undefined && w && w.mealId === row.id && w.key === acknowledged ? acknowledged : undefined;
      const r = await planDinner(sb, {
        householdId: household.id, week: d.week, weekMeals: d.weekMeals, days, slot, timeZone: household.time_zone,
        row, offline: off, acknowledged: ack,
      });
      if ("warn" in r) {
        shownWarning.current = { mealId: row.id, key: r.warn.key };
      } else {
        shownWarning.current = null;
        void reloadWeek();
      }
      return r;
    },
    [sb, household.id, household.time_zone, days, slot, reloadWeek],
  );

  // Try again reads everything this screen shows.
  const reload = useCallback(() => {
    setPoolFailed(false);
    salesReload();
    void reloadWeek();
    void readPool();
  }, [salesReload, reloadWeek, readPool, setPoolFailed]);
  const view = { ...sales, reload };

  return {
    view,
    dinners,
    // A failed week read fails the dinners as a failed pool read does: Try again (view.reload) reads both again.
    dinnersFailed: (poolFailed && pool === null) || (weekError && data === null),
    photos: pool?.photos ?? {},
    people: people ?? [],
    verdicts: pool?.verdicts ?? [],
    dinnerDates: pool?.dinners ?? [],
    today,
    slot,
    nextNight,
    everyNightPlanned,
    locationName: household.kroger_location_name ?? null,
    plan,
  };
}
