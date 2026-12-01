"use client";

// Plan my week's draft: thin wiring around the pure session (lib/plan/session.ts). It reads, it asks for prices and
// new recipes, and it keeps the draft on this phone. Nothing here writes to the database: that waits for "Use this week".
import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { ApiFailure, draftFromOption, newRecipes } from "@/components/add-meal/api";
import { useOffline } from "@/components/verdicts/useDinnerToAsk";
import { useWeekData } from "@/components/useWeekData";
import type { RecipeDraft } from "@/lib/ai/schemas";
import { listPlanMeals } from "@/lib/db/queries/plan";
import { mealPhotoSrcs, toFacts, toMeal } from "@/lib/db/queries/meals";
import { listDinnerDates, listVerdicts } from "@/lib/db/queries/verdicts";
import type { Household, MealRow, WeekMeal } from "@/lib/db/rows";
import { busyDays } from "@/lib/domain/busy";
import { mealFlags } from "@/lib/domain/flags";
import { urlKey, type Fixed, type PlanBase } from "@/lib/domain/plan";
import type { Meal, MealFacts, Person } from "@/lib/domain/types";
import { CUISINES, cuisineOf, type Cuisine } from "@/lib/domain/variety";
import { latestAnswer, summarize, type Dinner, type Verdict } from "@/lib/domain/verdicts";
import { daysOfWeek, todayIn, type Day } from "@/lib/domain/weeks";
import type { MatchRow } from "@/lib/list/matches";
import { requestMatches } from "@/lib/list/matches-client";
import { retryWithBackoff, singleFlight } from "@/lib/list/single-flight";
import { costFn, foodsToPrice } from "@/lib/plan/cost";
import { loadStored, readNewCount, saveStored, writeNewCount } from "@/lib/plan/draft-store";
import { draftMeal, openNights, planBase } from "@/lib/plan/inputs";
import { canUse, step, toStored, type FreshEntry, type SessionEvent } from "@/lib/plan/session";
import type { RecipeOption } from "@/lib/recipes/search/provider";
import { siteName } from "@/lib/recipes/sites";
import { buildList, useWeekList, type ListInputs } from "@/lib/useWeekList";

export interface PlanMeal {
  meal: Meal;
  row: MealRow | null;
  option: RecipeOption | null;
  photo: string | null;
  facts: MealFacts;
  sourceUrl: string | null;
  site: string | null;
}

type Count = 0 | 1 | 2 | 3;

interface Pool {
  rows: MealRow[];
  verdicts: Verdict[];
  dinners: Dinner[];
  photos: Record<string, string | null>;
}

/** At most this many foods are looked up at Fred Meyer in one draft session. */
const MAX_FOODS = 120;
/** New recipes are asked for at most once a minute. */
const ASK_GAP_MS = 60_000;

const matchKey = (m: Pick<MatchRow, "locationId" | "canonical">): string => `${m.locationId}|${m.canonical}`;

/** The list's inputs with the searches fetched here folded in: the newer `fetchedAt` wins. */
function withMatches(raw: ListInputs, fetched: ReadonlyMap<string, MatchRow>): ListInputs {
  if (fetched.size === 0) return raw;
  const byKey = new Map((raw.matches ?? []).map((m) => [matchKey(m), m]));
  for (const [k, f] of fetched) {
    const old = byKey.get(k);
    if (!old || f.fetchedAt > old.fetchedAt) byKey.set(k, f);
  }
  return { ...raw, matches: [...byKey.values()] };
}

/** Something to plan from: a favorite, or a meal most of the family liked last time. */
function plannable(pool: Pool): boolean {
  return pool.rows.some((r) => {
    if (r.is_favorite) return true;
    const a = latestAnswer(pool.verdicts, r.id);
    if (!a) return false;
    const { liked, tried } = summarize(a);
    return liked > 0 && liked * 2 >= tried;
  });
}

/** The pool's three most common kinds of cooking, most first (ties in the usual order). */
function topCuisines(base: PlanBase): Cuisine[] {
  const counts = new Map<Cuisine, number>();
  for (const c of base.pool) {
    const k = cuisineOf(c.meal);
    if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return [...counts]
    .sort((a, b) => b[1] - a[1] || CUISINES.indexOf(a[0]) - CUISINES.indexOf(b[0]))
    .slice(0, 3)
    .map(([k]) => k);
}

const draftFacts = (d: RecipeDraft): MealFacts => ({
  steps: d.steps,
  totalMinutes: d.totalMinutes,
  method: d.method,
  makeAhead: d.makeAhead,
  rating: d.rating,
  ratingCount: d.ratingCount,
  likes: d.likes,
});

const rowMeal = (row: MealRow, photo: string | null): PlanMeal => ({
  meal: toMeal(row),
  row,
  option: null,
  photo,
  facts: toFacts(row),
  sourceUrl: row.source_url,
  site: siteName(row.source_url),
});

function freshMeal({ option, draft }: FreshEntry): PlanMeal {
  return {
    meal: draftMeal(draft, `new:${urlKey(option.url)}`),
    row: null,
    option,
    photo: draft.photo?.url ?? (option.image || null),
    facts: draftFacts(draft),
    sourceUrl: option.url,
    site: siteName(option.url),
  };
}

/** A failed draft call that means "stop asking now"; any other failure moves on to the next recipe. */
const stops = (e: unknown): boolean =>
  e instanceof ApiFailure && (e.kind === "cap" || e.kind === "slow" || e.kind === "busy" || e.kind === "source_limit" || e.kind === "unauthorized");

/** The first draft never runs a budget step of its own: the one pass (P4) runs when prices land. */
const unlimited = (base: PlanBase): PlanBase => ({
  ...base,
  budget: { targetCents: Number.MAX_SAFE_INTEGER, cushionCents: 0 },
});

export function usePlanDraft(household: Household) {
  const { sb, data, error, changes, reload } = useWeekData(household);
  const list = useWeekList(household, data?.week.id ?? null);
  const offline = useOffline();
  const [session, dispatch] = useReducer(step, null);

  const slot = household.slots[0] ?? "dinner";
  const days = useMemo(() => daysOfWeek(household.week_start as Day), [household.week_start]);
  const today = todayIn(household.time_zone);
  const busy = useMemo(() => (data ? busyDays(data.busy.every, data.busy.thisWeek) : []), [data]);

  // ---------------------------------------------------------------------------------------------------------------
  // The pool: saved meals that could be planned, with verdicts, dinner dates and photos. A failed or empty read
  // keeps what is held (P7), so a draft on screen never blanks.
  const [pool, setPool] = useState<Pool | null>(null);
  const [flight] = useState(() => singleFlight());
  const readOk = useRef(false);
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
          setPool((prev) => (prev && rows.length === 0 ? prev : { rows, verdicts, dinners, photos }));
          readOk.current = true;
        } catch {
          readOk.current = false;
        }
      }),
    [flight, sb, household.id, slot],
  );

  // The first read, tried again with backoff while it fails; then once more each time the household changes.
  useEffect(() => {
    let cancel: (() => void) | null = null;
    let alive = true;
    void readPool().then(() => {
      if (alive && !readOk.current) {
        cancel = retryWithBackoff(async () => {
          await readPool();
          return readOk.current;
        });
      }
    });
    return () => {
      alive = false;
      cancel?.();
    };
  }, [readPool]);
  const seenChanges = useRef(changes);
  useEffect(() => {
    if (changes === seenChanges.current) return;
    seenChanges.current = changes;
    void readPool();
  }, [changes, readPool]);

  // ---------------------------------------------------------------------------------------------------------------
  // The list's inputs, with the Fred Meyer searches fetched here folded in.
  const [fetched, setFetched] = useState<ReadonlyMap<string, MatchRow>>(new Map());
  const listRaw = list.raw;
  const raw = useMemo(() => (listRaw ? withMatches(listRaw, fetched) : null), [listRaw, fetched]);
  const cost = useMemo(() => (raw ? costFn(raw) : null), [raw]);

  // The scorer's base, always from the latest data.
  const base = useMemo<PlanBase | null>(() => {
    if (!data || !pool || !cost) return null;
    return planBase({
      days,
      weekStart: data.week.week_start,
      today,
      slot,
      weekMeals: data.weekMeals,
      weekMealRows: data.meals,
      pool: pool.rows,
      people: data.people,
      verdicts: pool.verdicts,
      dinners: pool.dinners,
      busy,
      budget: { targetCents: household.budget_cents, cushionCents: household.cushion_cents },
      cost,
    });
  }, [data, pool, cost, days, today, slot, busy, household.budget_cents, household.cushion_cents]);

  const empty = pool !== null && !plannable(pool);

  // What every event and late answer reads: the latest of everything, never a value from an older render.
  const latest = useRef({ session, base, data, pool, raw, offline, empty });
  useLayoutEffect(() => {
    latest.current = { session, base, data, pool, raw, offline, empty };
  });

  // ---------------------------------------------------------------------------------------------------------------
  // Load, after the skeleton has painted. `sent` remembers what the session was last given, so a later read that
  // brings nothing new sends nothing.
  const sent = useRef<{ data: unknown; pool: unknown; raw: unknown }>({ data: null, pool: null, raw: null });
  const ready = !!base && !!data && !empty;
  useEffect(() => {
    if (session || !ready) return;
    const t = setTimeout(() => {
      const L = latest.current;
      if (L.session || !L.base || !L.data) return;
      sent.current = { data: L.data, pool: L.pool, raw: null }; // raw null: prices still have to land once
      dispatch({
        type: "loaded",
        base: unlimited(L.base),
        stored: loadStored(household.id, L.data.week.week_start, todayIn(household.time_zone)),
        newCount: readNewCount(),
        now: Date.now(),
      });
    }, 0);
    return () => clearTimeout(t);
  }, [session, ready, household.id, household.time_zone]);

  // Re-read on change: the week or the pool came back with something new.
  const hasSession = session !== null;
  useEffect(() => {
    if (!hasSession || !base || !data || !pool) return;
    if (sent.current.data === data && sent.current.pool === pool) return;
    sent.current = { ...sent.current, data, pool };
    dispatch({ type: "reloaded", base });
  }, [hasSession, base, data, pool]);

  // Save after every change, on this phone only.
  useEffect(() => {
    const week = latest.current.data?.week.week_start;
    if (session && week) saveStored(household.id, toStored(session, week, todayIn(household.time_zone)));
  }, [session, household.id, household.time_zone]);

  // ---------------------------------------------------------------------------------------------------------------
  // Meals by id: the week's own, the pool's and the new recipes found.
  const fresh = session?.fresh;
  const meals = useMemo(() => {
    const out = new Map<string, PlanMeal>();
    if (data) for (const [id, row] of data.meals) out.set(id, rowMeal(row, data.photos[id] ?? null));
    if (pool) for (const row of pool.rows) if (!out.has(row.id)) out.set(row.id, rowMeal(row, pool.photos[row.id] ?? null));
    for (const f of fresh ?? []) {
      const m = freshMeal(f);
      if (!out.has(m.meal.id)) out.set(m.meal.id, m);
    }
    return out as ReadonlyMap<string, PlanMeal>;
  }, [data, pool, fresh]);

  const nights = session?.nights;
  const drafted = useMemo(
    () => (nights ?? []).flatMap((n) => (n.kind === "draft" ? (meals.get(n.mealId)?.meal ?? []) : [])),
    [nights, meals],
  );

  // ---------------------------------------------------------------------------------------------------------------
  // Prices (a chosen store only): the drafted dinners' foods whose search is due, at most 120 a session.
  const [pricing, setPricing] = useState(false);
  const pricingNow = useRef(false);
  const askedFoods = useRef(new Set<string>());
  const pricesStopped = useRef(false);
  useEffect(() => {
    if (!hasSession || !raw?.locationId || offline || pricesStopped.current || pricingNow.current) return;
    const { foods, organic } = foodsToPrice(raw, drafted);
    const ask = foods.filter((f) => !askedFoods.current.has(f)).slice(0, Math.max(0, MAX_FOODS - askedFoods.current.size));
    if (ask.length === 0) return;
    for (const f of ask) askedFoods.current.add(f);
    pricingNow.current = true;
    setPricing(true);
    void requestMatches(ask, organic)
      .then(({ matches, limited, failed }) => {
        // A limited or failed answer stops asking for this session; whatever did come back is kept.
        if (limited || failed) pricesStopped.current = true;
        if (matches.length > 0) {
          setFetched((prev) => {
            const next = new Map(prev);
            for (const m of matches) {
              const old = next.get(matchKey(m));
              if (!old || m.fetchedAt > old.fetchedAt) next.set(matchKey(m), m);
            }
            return next;
          });
        }
      })
      .finally(() => {
        pricingNow.current = false;
        setPricing(false);
      });
  }, [hasSession, raw, drafted, offline]);

  // Prices landed: the first time once the first lookup is settled (P4's one pass runs here), then each time the
  // list's inputs change. Nothing is sent while a lookup is out.
  useEffect(() => {
    if (!hasSession || !base || !raw || pricing || pricingNow.current) return;
    if (sent.current.raw === raw) return;
    sent.current = { ...sent.current, raw };
    dispatch({ type: "pricesLanded", base });
  }, [hasSession, base, raw, pricing]);

  // ---------------------------------------------------------------------------------------------------------------
  // New recipes. The hook asks on its own once (on load, and after Start over), and again whenever the person changes
  // the count. It never asks on its own while a recipe has been traded away for money (`spent`): the person can
  // raise the count instead.
  const autoAsk = useRef(true);
  const personAsked = useRef(false);
  const asking = useRef(false);
  const lastAsk = useRef(-Infinity);
  const [wake, setWake] = useState(0);

  const find = useCallback(async (want: Count, epoch: number, cuisines: Cuisine[]) => {
    const failed = () => dispatch({ type: "newFailed", epoch });
    try {
      if (want === 0 || latest.current.offline) return failed();
      const { options } = await newRecipes(cuisines, want);
      const entries: FreshEntry[] = [];
      for (const option of options) {
        if (entries.length >= want) break; // the spare is never drafted unless one above fell through
        let draft: RecipeDraft;
        try {
          draft = await draftFromOption(option);
        } catch (e) {
          if (stops(e)) break;
          continue;
        }
        const people: Person[] = latest.current.data?.people ?? [];
        if (mealFlags(draftMeal(draft, `new:${urlKey(option.url)}`), people).some((f) => f.kind === "allergy")) continue;
        entries.push({ option, draft });
      }
      const b = latest.current.base;
      if (entries.length === 0 || !b) return failed();
      dispatch({ type: "newArrived", base: b, epoch, entries, now: Date.now() });
    } catch {
      failed();
    } finally {
      asking.current = false;
    }
  }, []);

  // A layout effect, so "Finding something new…" replaces the night before the first paint of the draft.
  useLayoutEffect(() => {
    void wake;
    const s = session;
    if (!s || !base || s.newCount === 0 || offline || empty || asking.current) return;
    if (s.newCount <= s.fresh.length) return;
    if (!personAsked.current && (!autoAsk.current || s.spent.length > 0)) return;
    const now = Date.now();
    const wait = lastAsk.current + ASK_GAP_MS - now;
    if (wait > 0) {
      const t = setTimeout(() => setWake((n) => n + 1), wait);
      return () => clearTimeout(t);
    }
    const ev: SessionEvent = { type: "newAsked", base, epoch: s.epoch, now };
    const next = step(s, ev);
    if (next === s || next === null) return; // nothing to find, or already finding
    autoAsk.current = false;
    personAsked.current = false;
    lastAsk.current = now;
    asking.current = true;
    dispatch(ev);
    void find(Math.min(3, next.findingDays.length) as Count, s.epoch, topCuisines(base));
  }, [session, base, offline, empty, wake, find]);

  // "Finding something new…" gives up after 12 s; the saved picks under it stand.
  const finding = session?.newState === "finding";
  useEffect(() => {
    if (!finding) return;
    const t = setInterval(() => dispatch({ type: "tick", now: Date.now() }), 1000);
    return () => clearInterval(t);
  }, [finding]);

  // ---------------------------------------------------------------------------------------------------------------
  // The person's taps.
  const withBase = useCallback((f: (b: PlanBase) => SessionEvent) => {
    const b = latest.current.base;
    if (b && latest.current.session) dispatch(f(b));
  }, []);
  const tryAnother = useCallback((day: Day) => withBase((base) => ({ type: "tryAnother", base, day })), [withBase]);
  const leaveOpen = useCallback((day: Day) => withBase((base) => ({ type: "leaveOpen", base, day })), [withBase]);
  const setNewCount = useCallback(
    (n: Count) => {
      writeNewCount(n);
      if (n > (latest.current.session?.newCount ?? 0)) personAsked.current = true;
      withBase((base) => ({ type: "setCount", base, n }));
    },
    [withBase],
  );
  const startOver = useCallback(() => {
    autoAsk.current = true;
    withBase((base) => ({ type: "startOver", base }));
  }, [withBase]);
  const listReload = list.reload;
  const retry = useCallback(() => {
    void reload();
    void readPool();
    void listReload();
  }, [reload, readPool, listReload]);

  // ---------------------------------------------------------------------------------------------------------------
  // What the screen shows.
  const totals = useMemo(() => {
    if (!raw || !base) return { cents: 0, unpriced: 0 };
    const { items } = buildList({ ...raw, entries: [...raw.entries, ...drafted.map((meal) => ({ meal, servings: null }))] });
    return { cents: base.cost(drafted).cents, unpriced: items.filter((i) => !i.haveIt && i.estimateCents === null).length };
  }, [raw, base, drafted]);

  const state: "loading" | "ready" | "empty" | "error" | "offline" = !data
    ? error || offline
      ? offline
        ? "offline"
        : "error"
      : "loading"
    : session
      ? "ready"
      : empty
        ? "empty"
        : "loading";

  const weekMeals: WeekMeal[] = data?.weekMeals ?? [];
  const fixed: Fixed[] = base?.fixed ?? [];
  const open: Day[] = data
    ? openNights({ days, weekStart: data.week.week_start, today, weekMeals: data.weekMeals, slot })
    : [];

  return {
    state,
    days,
    busy,
    slot,
    fixed,
    weekMeals,
    open,
    session,
    meals,
    people: data?.people ?? [],
    verdicts: pool?.verdicts ?? [],
    dinners: pool?.dinners ?? [],
    today,
    cost: { cents: totals.cents, unpriced: totals.unpriced, pricing, exact: !!raw?.locationId },
    offline,
    /** "Use this week" waits while new recipes are being found (P12). */
    canUse: session !== null && canUse(session),
    tryAnother,
    leaveOpen,
    setNewCount,
    startOver,
    retry,
  };
}
