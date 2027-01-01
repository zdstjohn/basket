"use client";

// Use it up: thin wiring. The week comes from useWeekData; the foods have one subscription of their own; the saved
// dinners are read beside them. Every write goes through addFood, removeFood or planDinner (lib/use-up/actions.ts).
// The list is never mounted here, so this screen makes no Kroger or AI requests.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useOffline } from "@/components/verdicts/useDinnerToAsk";
import { useWeekData } from "@/components/useWeekData";
import { useShownWeek } from "@/components/useWeekPick";
import { getMeals, mealPhotoSrcs, toMeal } from "@/lib/db/queries/meals";
import { listPlanMeals } from "@/lib/db/queries/plan";
import { setBusyChoice } from "@/lib/db/queries/busy";
import type { NightAnswer } from "@/lib/plan/answers";
import { listUseUp } from "@/lib/db/queries/use-up";
import { listDinnerDates, listVerdicts } from "@/lib/db/queries/verdicts";
import { listWeekMeals } from "@/lib/db/queries/weeks";
import type { Household, MealRow, WeekMeal } from "@/lib/db/rows";
import { busyDays } from "@/lib/domain/busy";
import type { Person } from "@/lib/domain/types";
import type { Dinner, Verdict } from "@/lib/domain/verdicts";
import { daysOfWeek, dinnerDate, todayIn, type Day } from "@/lib/domain/weeks";
import { singleFlight } from "@/lib/list/single-flight";
import { plannable } from "@/lib/plan/flow";
import type { PlanBase } from "@/lib/domain/plan";
import { openNights, planBase } from "@/lib/plan/inputs";
import { subscribeHousehold } from "@/lib/realtime";
import { addFood, planDinner, removeFood, type PlanShow } from "@/lib/use-up/actions";
import { nextOpen } from "@/lib/use-up/add";
import { cachedUseUp } from "@/lib/use-up/cache";
import { foodKey, rankByUse, recentFresh, type UseUpDinner } from "@/lib/use-up/match";
import { USE_UP_COPY } from "@/lib/use-up/words";

const NO_ROWS: MealRow[] = [];

interface Pool {
  rows: MealRow[];
  verdicts: Verdict[];
  dinners: Dinner[];
  photos: Record<string, string | null>;
}

export interface UseUp {
  state: "loading" | "ready" | "offline-cached" | "failed";
  foods: string[];
  recent: string[];
  dinners: UseUpDinner[];
  /** Every saved dinner, and the week as Plan my week's scorer reads it (with no prices). Null until read. */
  rows: MealRow[];
  base: PlanBase | null;
  photos: Record<string, string | null>;
  people: Person[];
  verdicts: Verdict[];
  dinnerDates: Dinner[];
  today: string;
  /** The nights still to come with no dinner, and the nights marked busy. */
  open: Day[];
  busy: Day[];
  /** The nights from today on that already have a dinner. */
  planned: Day[];
  /** Saved dinners Plan my week could pick from: false for a household with no favorites yet. */
  canPlan: boolean;
  nextNight: Day | null;
  everyNightPlanned: boolean;
  slot: string;
  offline: boolean;
  live: boolean;
  add(typed: string): Promise<string | null>;
  remove(food: string): Promise<string | null>;
  plan(row: MealRow, acknowledged?: string): Promise<PlanShow>;
  /** Dinners last week, to repeat instead of planning. */
  lastWeekCount: number;
  /** Keeps which nights are quick with the week, so its rows and Add a dinner know too. Never says when it fails. */
  keepQuick(nights: Partial<Record<Day, NightAnswer>>): Promise<void>;
  retry(): void;
}

const noCost: PlanBase["cost"] = () => ({ cents: 0, unpriced: new Set() });

/** This week's dinners that were cooked (not leftovers), in the week's order. */
const cookedInOrder = (weekMeals: WeekMeal[], days: Day[]): WeekMeal[] =>
  weekMeals.filter((w) => !w.leftover_of).sort((a, b) => days.indexOf(a.day as Day) - days.indexOf(b.day as Day));

export function useUseUp(household: Household): UseUp {
  const { sb, data, error, changes, reload } = useWeekData(household);
  const { weekStart } = useShownWeek(household);
  const offline = useOffline();
  const slot = household.slots?.[0] ?? "dinner";
  const days = useMemo(() => daysOfWeek(household.week_start as Day), [household.week_start]);
  const today = todayIn(household.time_zone);
  const weekId = data?.week.id ?? null;

  // ---------------------------------------------------------------------------------------------------------------
  // Foods. Each read has a number; only the newest read's answer is kept, and every answered write starts a new
  // read, so a read that went out before a write answered can never undo it.
  const [foods, setFoods] = useState<string[] | null>(null);
  const [foodsFailed, setFoodsFailed] = useState(false);
  const [live, setLive] = useState(false);
  // A new week starts empty: last week's chips never show while its read is out, or after that read fails.
  const [foodsWeek, setFoodsWeek] = useState(weekId);
  if (weekId !== foodsWeek) {
    setFoodsWeek(weekId);
    if (foodsWeek !== null) {
      setFoods(null);
      setFoodsFailed(false);
    }
  }
  const readNo = useRef(0);
  const weekRef = useRef<string | null>(weekId);
  useLayoutEffect(() => {
    weekRef.current = weekId;
  });
  const readFoods = useCallback(async () => {
    const id = weekRef.current;
    if (!id) return;
    const mine = ++readNo.current;
    try {
      const got = await listUseUp(sb, id);
      if (mine !== readNo.current || id !== weekRef.current) return;
      setFoods(got);
      setFoodsFailed(false);
    } catch {
      // A failed re-read keeps what is held and says nothing; a failed first read shows Try again.
      if (mine === readNo.current) setFoodsFailed(true);
    }
  }, [sb, setFoods, setFoodsFailed]);

  useEffect(() => {
    if (weekId) void readFoods();
  }, [weekId, readFoods]);
  useEffect(() => {
    const reads = readNo;
    const stop = subscribeHousehold(household.id, ["week_use_up"], () => void readFoods(), setLive);
    return () => {
      // Leaving: an answer still out is dropped.
      reads.current++;
      stop();
    };
  }, [household.id, readFoods]);

  // ---------------------------------------------------------------------------------------------------------------
  // The pool: saved dinners, how they went and their photos. Read on open and on each change to the household.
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
  // Last week's cooked dinners, for the recent taps: one read per last week.
  const lastWeekId = data?.lastWeek && data.lastWeek.count > 0 ? data.lastWeek.id : null;
  const [lastWeek, setLastWeek] = useState<{ id: string; meals: MealRow[] } | null>(null);
  const heldRows = useRef<Map<string, MealRow>>(new Map());
  useLayoutEffect(() => {
    heldRows.current = new Map([...(pool?.rows ?? []).map((r) => [r.id, r] as const), ...(data?.meals ?? new Map())]);
  });
  useEffect(() => {
    if (!lastWeekId) return;
    let alive = true;
    (async () => {
      try {
        const rows = cookedInOrder(await listWeekMeals(sb, lastWeekId), days);
        const ids = [...new Set(rows.map((r) => r.meal_id))];
        const missing = ids.filter((id) => !heldRows.current.has(id));
        const fetched = missing.length > 0 ? await getMeals(sb, missing) : [];
        const byId = new Map([...heldRows.current, ...fetched.map((m) => [m.id, m] as const)]);
        if (alive) setLastWeek({ id: lastWeekId, meals: rows.flatMap((r) => byId.get(r.meal_id) ?? []) });
      } catch {
        // No recent taps from last week; this week's still show.
      }
    })();
    return () => {
      alive = false;
    };
  }, [sb, lastWeekId, days]);

  // ---------------------------------------------------------------------------------------------------------------
  const offlineCached = data === null && offline;
  const shownFoods = useMemo(
    () =>
      offlineCached
        ? (cachedUseUp(household.id, weekStart) ?? [])
        : (foods ?? []),
    [offlineCached, foods, household.id, weekStart],
  );

  const state: UseUp["state"] = offlineCached
    ? "offline-cached"
    : data && foods !== null && pool
      ? "ready"
      : error || foodsFailed || poolFailed
        ? "failed"
        : "loading";
  const ready = state === "ready";

  const dinners = useMemo(
    () => (ready && pool ? rankByUse(pool.rows, shownFoods, pool.verdicts) : []),
    [ready, pool, shownFoods],
  );

  const recent = useMemo(() => {
    if (!ready || !data) return [];
    const thisWeek = cookedInOrder(data.weekMeals, days).flatMap((w) => data.meals.get(w.meal_id) ?? []);
    const last = lastWeek && lastWeek.id === lastWeekId ? lastWeek.meals : [];
    return recentFresh([...thisWeek, ...last].map(toMeal), shownFoods);
  }, [ready, data, days, lastWeek, lastWeekId, shownFoods]);

  const open = useMemo(
    () => (data ? openNights({ days, weekStart: data.week.week_start, today, weekMeals: data.weekMeals, slot }) : []),
    [data, days, today, slot],
  );
  const busy = useMemo(() => (data ? busyDays(data.busy.every, data.busy.thisWeek) : []), [data]);
  const planned = useMemo(
    () =>
      data
        ? days.filter(
            (d) => dinnerDate(data.week.week_start, d) >= today && data.weekMeals.some((w) => w.day === d && w.slot === slot),
          )
        : [],
    [data, days, today, slot],
  );
  const base = useMemo(
    () =>
      data && pool
        ? planBase({
            days, weekStart: data.week.week_start, today, slot, weekMeals: data.weekMeals, weekMealRows: data.meals, pool: pool.rows,
            people: data.people, verdicts: pool.verdicts, dinners: pool.dinners, busy, useUp: shownFoods,
            budget: { targetCents: 0, cushionCents: 0 }, cost: noCost,
          })
        : null,
    [data, pool, days, today, slot, busy, shownFoods],
  );
  const nextNight = data
    ? nextOpen({ days, weekStart: data.week.week_start, today, weekMeals: data.weekMeals, slot })
    : null;
  const everyNightPlanned = data
    ? days.every((d) => data.weekMeals.some((w) => w.day === d && w.slot === slot))
    : false;

  // ---------------------------------------------------------------------------------------------------------------
  // Actions read the latest of everything, never a value from an older render.
  const latest = useRef({ data, foods: shownFoods, offline });
  useLayoutEffect(() => {
    latest.current = { data, foods: shownFoods, offline };
  });

  const add = useCallback(
    async (typed: string): Promise<string | null> => {
      const { data: d, foods: held, offline: off } = latest.current;
      if (!d) return off ? USE_UP_COPY.offline : null;
      const r = await addFood(sb, { householdId: household.id, weekId: d.week.id, foods: held, typed, offline: off });
      const added = r.foods.filter((f) => !held.includes(f));
      if (added.length > 0) {
        // Applied to the list as it is now, so a change that answered meanwhile is kept.
        setFoods((cur) => {
          const list = cur ?? [];
          return [...list, ...added.filter((f) => !list.some((c) => foodKey(c) === foodKey(f)))];
        });
        void readFoods();
      } else if (r.say === USE_UP_COPY.repeat || r.say === USE_UP_COPY.full) {
        // The server may know a food or a 12th this phone hasn't seen yet (realtime may be down): read again.
        void readFoods();
      }
      return r.say;
    },
    [sb, household.id, readFoods, setFoods],
  );

  const remove = useCallback(
    async (food: string): Promise<string | null> => {
      const { data: d, foods: held, offline: off } = latest.current;
      if (!d) return off ? USE_UP_COPY.offline : null;
      const r = await removeFood(sb, { weekId: d.week.id, foods: held, food, offline: off });
      if (r.say === null) {
        setFoods((cur) => (cur ?? []).filter((f) => f !== food));
        void readFoods();
      }
      return r.say;
    },
    [sb, readFoods, setFoods],
  );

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
        void reload();
      }
      return r;
    },
    [sb, household.id, household.time_zone, days, slot, reload],
  );

  const keepQuick = useCallback(
    async (nights: Partial<Record<Day, NightAnswer>>) => {
      const d = latest.current.data;
      if (!d) return;
      const marked = busyDays(d.busy.every, d.busy.thisWeek);
      try {
        for (const [day, answer] of Object.entries(nights) as [Day, NightAnswer][]) {
          if (answer === "quick" && !marked.includes(day)) await setBusyChoice(sb, household.id, d.week.id, day, "week");
          if (answer === "cook" && marked.includes(day)) await setBusyChoice(sb, household.id, d.week.id, day, "no");
        }
      } catch {
        // The plan itself has the answers; only the reminder on the week is missing.
      }
    },
    [sb, household.id],
  );

  const retry = useCallback(() => {
    setFoodsFailed(false);
    setPoolFailed(false);
    void reload();
    void readFoods();
    void readPool();
  }, [reload, readFoods, readPool, setFoodsFailed, setPoolFailed]);

  return {
    state,
    foods: shownFoods,
    recent,
    dinners,
    rows: pool?.rows ?? NO_ROWS,
    base,
    photos: pool?.photos ?? {},
    people: data?.people ?? [],
    verdicts: pool?.verdicts ?? [],
    dinnerDates: pool?.dinners ?? [],
    today,
    open,
    busy,
    planned,
    canPlan: pool ? plannable(pool.rows, pool.verdicts) : false,
    nextNight,
    everyNightPlanned,
    slot,
    offline,
    live,
    add,
    remove,
    plan,
    lastWeekCount: data?.lastWeek?.count ?? 0,
    keepQuick,
    retry,
  };
}
