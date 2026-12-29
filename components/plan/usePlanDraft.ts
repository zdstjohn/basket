"use client";

// Plan my week's draft: thin wiring around the pure session (lib/plan/session.ts). It reads, it asks for prices and
// new recipes, and it keeps the draft on this phone. Nothing here writes to the database until "Use this week"
// (`addDraftToWeek`, lib/plan/use.ts).
import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ApiFailure, draftFromOption, newRecipes } from "@/components/add-meal/api";
import { useOffline } from "@/components/verdicts/useDinnerToAsk";
import { useWeekData } from "@/components/useWeekData";
import { useWeekHref, useWeekPick } from "@/components/useWeekPick";
import { useStoreSales } from "@/components/sales/useStoreSales";
import type { RecipeDraft } from "@/lib/ai/schemas";
import { listPlanMeals } from "@/lib/db/queries/plan";
import { mealPhotoSrcs, toFacts, toMeal } from "@/lib/db/queries/meals";
import { listDinnerDates, listVerdicts } from "@/lib/db/queries/verdicts";
import type { Household, MealRow, WeekMeal } from "@/lib/db/rows";
import { busyDays } from "@/lib/domain/busy";
import { ingredientNames, mealFlags } from "@/lib/domain/flags";
import { isLeftOut, NO_LIKES, type Likes } from "@/lib/domain/likes";
import { ALL_NEW, urlKey, type Fixed, type NewCount, type PlanBase } from "@/lib/domain/plan";
import type { Meal, MealFacts, Person } from "@/lib/domain/types";
import type { Cuisine } from "@/lib/domain/variety";
import type { Dinner, Verdict } from "@/lib/domain/verdicts";
import { daysOfWeek, todayIn, type Day } from "@/lib/domain/weeks";
import type { MatchRow } from "@/lib/list/matches";
import { requestMatches } from "@/lib/list/matches-client";
import { safewayCounted } from "@/lib/list/prices";
import { singleFlight } from "@/lib/list/single-flight";
import { costFn, foodsToPrice } from "@/lib/plan/cost";
import { changedWeek, markAdded, mergeAdded, saveNotice, stillToAdd, type AddedSoFar } from "@/lib/plan/added";
import { foodsToFind, foodsUsed, offNights, withAnswers, type PlanAnswers } from "@/lib/plan/answers";
import { clearStored, loadStored, readNewCount, saveStored } from "@/lib/plan/draft-store";
import { draftMeal, openNights, planBase } from "@/lib/plan/inputs";
import { SALES_WAIT_MS, salesSettled } from "@/lib/plan/sales-wait";
import { planSaleFoods } from "@/lib/sales/dinners";
import {
  decideAsk, excludeKeys, freshLeads, matchKey, plannable, screenState, stillWanted, stopsDrafting, swapAsk, topCuisines, withMatches,
} from "@/lib/plan/flow";
import { canUse, fills, nightsToFill, savedInstead, step, toStored, type FreshEntry, type SessionEvent } from "@/lib/plan/session";
import { addDraftToWeek, SaveFailedError } from "@/lib/plan/use";
import type { RecipeOption } from "@/lib/recipes/search/provider";
import { siteName } from "@/lib/recipes/sites";
import { buildList, useWeekList } from "@/lib/useWeekList";
import { weekStartOf } from "@/lib/week/pick";

export interface PlanMeal {
  meal: Meal;
  row: MealRow | null;
  option: RecipeOption | null;
  photo: string | null;
  facts: MealFacts;
  sourceUrl: string | null;
  site: string | null;
}

interface Pool {
  rows: MealRow[];
  verdicts: Verdict[];
  dinners: Dinner[];
  photos: Record<string, string | null>;
}

/** At most this many foods are looked up at Fred Meyer in one draft session. */
const MAX_FOODS = 120;
/** New recipes turned into dinners at the same time when a whole week needs them. */
const DRAFTS_AT_ONCE = 3;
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

/** How long the skeleton waits for the week, the pool and the list inputs before offering Try again. */
const LOAD_WAIT_MS = 10_000;

/** The first draft never runs a budget step of its own: the one pass (P4) runs when prices land. */
const unlimited = (base: PlanBase): PlanBase => ({
  ...base,
  budget: { targetCents: Number.MAX_SAFE_INTEGER, cushionCents: 0 },
});

/** What the questions were just answered with; null for a draft kept from earlier today. */
export interface Asked { answers: PlanAnswers; foods: string[]; count: NewCount }

export function usePlanDraft(household: Household, asked: Asked | null) {
  const pick = useWeekPick();
  const weekHref = useWeekHref();
  const { sb, data, error, changes, reload } = useWeekData(household);
  const list = useWeekList(household, data?.week.id ?? null);
  const offline = useOffline();
  const [session, dispatch] = useReducer(step, null);
  const hasSession = session !== null;

  const slot = household.slots[0] ?? "dinner";
  const days = useMemo(() => daysOfWeek(household.week_start as Day), [household.week_start]);
  const today = todayIn(household.time_zone);
  const busy = useMemo(() => (data ? busyDays(data.busy.every, data.busy.thisWeek) : []), [data]);
  // The draft kept on this phone, read once: this screen only ever mounts on the phone (PlanFlow waits for it).
  const [stored] = useState(() =>
    loadStored(household.id, weekStartOf(pick, household), todayIn(household.time_zone)),
  );
  const answers = stored?.answers ?? asked?.answers ?? null;
  const likes = answers?.likes ?? NO_LIKES;
  // How many new recipes: as just answered, as this draft was made with, or as last time.
  const [count] = useState<NewCount>(() => asked?.count ?? stored?.newCount ?? readNewCount());

  // ---------------------------------------------------------------------------------------------------------------
  // The pool: saved meals that could be planned, with verdicts, dinner dates and photos. A failed or empty read
  // keeps what is held (P7), so a draft on screen never blanks.
  const [pool, setPool] = useState<Pool | null>(null);
  const [flight] = useState(() => singleFlight());
  // The last read failed. Shown (with Try again) while there is no draft; never retried silently (I2).
  const [poolFailed, setPoolFailed] = useState(false);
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
          setPoolFailed(false);
        } catch {
          setPoolFailed(true);
        }
      }),
    [flight, sb, household.id, slot],
  );

  // The first read; then once more each time the household changes. Try again reads it again.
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
  // The list's inputs, with the Fred Meyer searches fetched here folded in.
  const [fetched, setFetched] = useState<ReadonlyMap<string, MatchRow>>(new Map());
  const listRaw = list.raw;
  const raw = useMemo(() => (listRaw ? withMatches(listRaw, fetched) : null), [listRaw, fetched]);
  const cost = useMemo(() => (raw ? costFn(raw) : null), [raw]);

  // ---------------------------------------------------------------------------------------------------------------
  // What's really on sale (the one sales read: no Kroger or AI request). The first draft waits for it at most 2 s
  // (P19); then, or on an error or with no store, it drafts with none. The foods are held once taken, so a late
  // answer never reshuffles the draft.
  const sales = useStoreSales(household);
  const [salesStart] = useState(() => Date.now());
  const [salesClock, setSalesClock] = useState(salesStart);
  const salesLoading = sales.state === "loading";
  useEffect(() => {
    if (!salesLoading) return;
    const t = setTimeout(() => setSalesClock(Date.now()), Math.max(0, salesStart + SALES_WAIT_MS - Date.now()));
    return () => clearTimeout(t);
  }, [salesLoading, salesStart]);
  const [saleFoods, setSaleFoods] = useState<string[] | null>(null);
  if (saleFoods === null && raw && salesSettled(sales.state, salesStart, salesClock)) {
    setSaleFoods(
      sales.state === "ready" && sales.current
        ? planSaleFoods(sales.sales, { alwaysHave: raw.alwaysHave, useUp: raw.useUp ?? [] })
        : [],
    );
  }

  // The foods at home. The ones just given stand until the list has read them back, so the first draft never misses one.
  const listFoods = raw?.useUp;
  const askedFoods = asked?.foods;
  const [foodsRead, setFoodsRead] = useState(false);
  if (!foodsRead && listFoods && (askedFoods ?? []).every((f) => listFoods.includes(f))) setFoodsRead(true);
  const foods = useMemo(() => (foodsRead ? listFoods : (askedFoods ?? listFoods)) ?? [], [foodsRead, listFoods, askedFoods]);

  // The scorer's base, always from the latest data.
  const base = useMemo<PlanBase | null>(() => {
    if (!data || !pool || !cost) return null;
    const plain = planBase({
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
      useUp: foods,
      saleFoods: saleFoods ?? [],
    });
    return answers ? withAnswers(plain, answers) : plain;
  }, [data, pool, cost, foods, answers, saleFoods, days, today, slot, busy, household.budget_cents, household.cushion_cents]);

  // None of the family's own to plan from: every night gets a new recipe, even with the count left at None before.
  const allNew = pool !== null && !plannable(pool.rows, pool.verdicts);

  // What every event and late answer reads: the latest of everything, never a value from an older render.
  const latest = useRef({ session, base, data, pool, raw, offline, likes });
  useLayoutEffect(() => {
    latest.current = { session, base, data, pool, raw, offline, likes };
  });

  // ---------------------------------------------------------------------------------------------------------------
  // Load, after the skeleton has painted. `sent` remembers what the session was last given, so a later read that
  // brings nothing new sends nothing.
  const sent = useRef<{ data: unknown; pool: unknown; raw: unknown }>({ data: null, pool: null, raw: null });
  const ready = !!base && !!data && saleFoods !== null;

  // The skeleton waits at most 10 s for the week, the pool and the list inputs; then Try again (I2).
  const [waitedOut, setWaitedOut] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (ready || hasSession) return;
    const t = setTimeout(() => setWaitedOut(true), LOAD_WAIT_MS);
    return () => clearTimeout(t);
  }, [ready, hasSession, attempt]);
  useEffect(() => {
    if (session || !ready) return;
    const t = setTimeout(() => {
      const L = latest.current;
      if (L.session || !L.base || !L.data) return;
      sent.current = { data: L.data, pool: L.pool, raw: null }; // raw null: prices still have to land once
      dispatch({
        type: "loaded",
        base: unlimited(L.base),
        stored: stored && stored.weekStart === L.data.week.week_start ? stored : null,
        off: answers ? offNights(L.base.open, answers) : [],
        newCount: allNew && count === 0 ? 1 : count,
        now: Date.now(),
      });
    }, 0);
    return () => clearTimeout(t);
  }, [session, ready, stored, answers, allNew, count]);

  // Re-read on change: the week or the pool came back with something new.
  useEffect(() => {
    if (!hasSession || !base || !data || !pool) return;
    if (sent.current.data === data && sent.current.pool === pool) return;
    sent.current = { ...sent.current, data, pool };
    dispatch({ type: "reloaded", base });
  }, [hasSession, base, data, pool]);

  // Save after every change, on this phone only; never again once "Use this week" has gone through.
  const used = useRef(false);
  useEffect(() => {
    const week = latest.current.data?.week.week_start;
    if (session && week && !used.current) {
      saveStored(household.id, { ...toStored(session, week, todayIn(household.time_zone)), ...(answers ? { answers } : {}) });
    }
  }, [session, answers, household.id, household.time_zone]);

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

  // Which of the foods at home the draft uses, and which it leaves.
  const foodUse = useMemo(
    () => (nights && base ? foodsUsed(foods, nights, base, (id) => meals.get(id)?.meal ?? null) : { used: [], left: [] }),
    [nights, base, foods, meals],
  );

  // ---------------------------------------------------------------------------------------------------------------
  // Prices (a chosen store only): the drafted dinners' foods whose search is due, at most 120 a session.
  const [pricing, setPricing] = useState(false);
  const pricingNow = useRef(false);
  const pricedFoods = useRef(new Set<string>());
  const pricesStopped = useRef(false);
  useEffect(() => {
    if (!hasSession || !raw?.locationId || offline || pricesStopped.current || pricingNow.current) return;
    const { foods, organic } = foodsToPrice(raw, drafted);
    const ask = foods.filter((f) => !pricedFoods.current.has(f)).slice(0, Math.max(0, MAX_FOODS - pricedFoods.current.size));
    if (ask.length === 0) return;
    for (const f of ask) pricedFoods.current.add(f);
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

  // Every night new: the one money pass waits for the recipes, so it runs when the search is over.
  const settledNew = session !== null && session.newCount === ALL_NEW && session.priced && !session.budgetPassDone && session.newState !== "finding";
  useEffect(() => {
    const b = latest.current.base;
    if (settledNew && b && !pricingNow.current) dispatch({ type: "pricesLanded", base: b });
  }, [settledNew]);

  // ---------------------------------------------------------------------------------------------------------------
  // New recipes. The hook asks once, on load, and never while a recipe has been traded away for money (`spent`); after
  // that only when the person taps Look again. The count is one of the questions, so changing it makes a new draft.
  const autoAsk = useRef(true);
  const personAsked = useRef(false);
  const asking = useRef(false);
  const lastAsk = useRef(-Infinity);
  const [wake, setWake] = useState(0);

  /** The recipe turned into a dinner; null when it cannot be, or is no good here. `stop`: no more can be drafted now. */
  const draftOne = useCallback(async (option: RecipeOption, stop: () => void): Promise<FreshEntry | null> => {
    const s = latest.current.session;
    // A recipe already found or spent in this draft is never drafted again.
    if (s && freshLeads([option], s).length === 0) return null;
    let draft: RecipeDraft;
    try {
      draft = await draftFromOption(option);
    } catch (e) {
      if (e instanceof ApiFailure && stopsDrafting(e.kind)) stop();
      return null;
    }
    const people: Person[] = latest.current.data?.people ?? [];
    const meal = draftMeal(draft, `new:${urlKey(option.url)}`);
    if (mealFlags(meal, people).some((f) => f.kind === "allergy")) return null;
    if (isLeftOut(latest.current.likes.avoid, meal.name, ingredientNames(meal))) return null;
    return { option, draft };
  }, []);

  const find = useCallback(async (o: {
    want: number; quick: number; fill: boolean; epoch: number; cuisines: Cuisine[]; exclude: string[]; withFoods: string[]; likes: Likes;
  }) => {
    const { want, fill, epoch } = o;
    const failed = () => dispatch({ type: "newFailed", epoch });
    // Past the time limit nothing more is drafted: the answer would be dropped (I3).
    const wanted = () => stillWanted(latest.current.session, epoch);
    try {
      if (want === 0 || latest.current.offline) return failed();
      const { options } = await newRecipes(o.cuisines, want, o.exclude, o.withFoods, o.quick, o.likes);
      const entries: FreshEntry[] = [];
      let stopped = false;
      const queue = [...options];
      const work = async (): Promise<void> => {
        for (;;) {
          // The spare is never drafted unless one above fell through, or there is no dinner of their own to swap to.
          const option = stopped || (!fill && entries.length >= want) || !wanted() ? undefined : queue.shift();
          if (!option) return;
          const entry = await draftOne(option, () => (stopped = true));
          if (!entry) continue;
          entries.push(entry);
          // Nights with nothing under them fill one by one, as each recipe is read.
          const now = latest.current.base;
          if (fill && now && wanted()) dispatch({ type: "newArrived", base: now, epoch, entries: [entry], now: Date.now(), more: true });
        }
      };
      await Promise.all(Array.from({ length: fill ? DRAFTS_AT_ONCE : 1 }, work));
      const b = latest.current.base;
      if (!wanted()) return;
      if (fill || entries.length === 0 || !b) return failed(); // filling: what was found has landed; the search is over
      dispatch({ type: "newArrived", base: b, epoch, entries, now: Date.now() });
    } catch {
      failed();
    } finally {
      asking.current = false;
      // Look again: an ask held back while this one was out goes now.
      setWake((n) => n + 1);
    }
  }, [draftOne]);

  /** A Swap with nothing left to take: one more recipe for that night, from the picked cuisines. */
  const findSwap = useCallback(async (o: { day: Day; epoch: number; quick: number; cuisines: Cuisine[]; exclude: string[]; withFoods: string[]; likes: Likes }) => {
    const { day, epoch } = o;
    const entries: FreshEntry[] = [];
    const wanted = () => {
      const s = latest.current.session;
      return !!s && s.epoch === epoch && s.swapping.includes(day);
    };
    try {
      let stopped = false;
      const { options } = await newRecipes(o.cuisines, 1, o.exclude, o.withFoods, o.quick, o.likes);
      for (const option of options) {
        if (stopped || entries.length > 0 || !wanted()) break;
        const entry = await draftOne(option, () => (stopped = true));
        if (entry) entries.push(entry);
      }
    } catch {
      // Nothing found: the dinner that was there stands, and the night says so.
    } finally {
      asking.current = false;
      const b = latest.current.base;
      if (b) dispatch({ type: "swapArrived", base: b, epoch, day, entries });
      setWake((n) => n + 1);
    }
  }, [draftOne]);

  // A layout effect, so "Finding something new…" replaces the night before the first paint of the draft.
  useLayoutEffect(() => {
    void wake;
    const d = decideAsk({
      session, base, offline, asking: asking.current,
      personAsked: personAsked.current, autoAsk: autoAsk.current, lastAsk: lastAsk.current, now: Date.now(),
    });
    if (d.kind === "wait") {
      const t = setTimeout(() => setWake((n) => n + 1), d.ms);
      return () => clearTimeout(t);
    }
    if (d.kind === "skip" || !session || !base) return;
    autoAsk.current = false;
    personAsked.current = false;
    lastAsk.current = d.event.now;
    asking.current = true;
    dispatch(d.event);
    // A craving that has its dinner is not looked for again.
    const had = session.fresh.map((f) => f.option.craving);
    void find({
      want: d.want, quick: d.quick, fill: fills(session), epoch: session.epoch, cuisines: topCuisines(base.pool),
      exclude: excludeKeys(session), withFoods: foodsToFind(foodUse), likes: { ...likes, cravings: likes.cravings.filter((c) => !had.includes(c)) },
    });
  }, [session, base, offline, wake, find, foodUse, likes]);

  // A Swap that ran out of recipes asks for one more, one night at a time and never beside the week's own search.
  useEffect(() => {
    if (!session || !base || asking.current) return;
    const ask = swapAsk(session, likes.tastes, days);
    if (!ask) return;
    asking.current = true;
    void findSwap({
      day: ask.day, epoch: session.epoch, quick: base.busy.includes(ask.day) ? 1 : 0, cuisines: topCuisines(base.pool),
      exclude: excludeKeys(session), withFoods: foodsToFind(foodUse), likes: { tastes: ask.tastes, cravings: [], avoid: likes.avoid },
    });
  }, [session, base, wake, findSwap, foodUse, likes, days]);

  /** Look again: the person's own ask, so it goes at once. */
  const lookAgain = useCallback(() => {
    personAsked.current = true;
    lastAsk.current = -Infinity;
    setWake((n) => n + 1);
  }, []);

  // "Finding something new…" gives up after 12 s, or 45 s for a night with nothing under it; the saved picks under it stand.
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
  const tryAnother = useCallback((day: Day) => withBase((base) => ({ type: "tryAnother", base, day, ...(latest.current.offline ? {} : { now: Date.now() }) })), [withBase]);
  const leaveOpen = useCallback((day: Day) => withBase((base) => ({ type: "leaveOpen", base, day })), [withBase]);
  const listReload = list.reload;
  const retry = useCallback(() => {
    setWaitedOut(false);
    setPoolFailed(false);
    setAttempt((n) => n + 1);
    void reload();
    void readPool();
    void listReload();
  }, [reload, readPool, listReload]);

  // ---------------------------------------------------------------------------------------------------------------
  // "Use this week": the one write. A ref set on entry, not only state, so a fast double tap runs once (P3).
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  // A save that failed part way (I1): the nights that went in, and the new recipes that didn't save. A failed save
  // is never said as "left open": those nights stay in the draft, and Use this week adds just what is left.
  const [addedSoFar, setAddedSoFar] = useState<AddedSoFar | null>(null);
  const [failedDays, setFailedDays] = useState<Day[]>([]);
  const soFar = useRef<AddedSoFar | null>(null);
  const usingNow = useRef(false);
  // Recipes saved by an earlier try, before the `saved` event has reached the session: a retry never saves twice.
  const savedNow = useRef<Record<string, string>>({});
  const addToWeek = useCallback(async () => {
    const { session: s, data: d, offline: off } = latest.current;
    if (usingNow.current || !s || !d || off || !canUse(s)) return;
    const nights = stillToAdd(s.nights, soFar.current);
    if (!nights.some((n) => n.kind === "draft")) return;
    usingNow.current = true;
    setSaving(true);
    setSaveError(false);
    // The drafts by new-recipe id; the recipe page's own link is the one stored.
    const fresh = new Map(
      s.fresh.map((f) => [`new:${urlKey(f.option.url)}`, { ...f.draft, sourceUrl: f.draft.sourceUrl ?? f.option.url }] as const),
    );
    const noteOf = (r: AddedSoFar): AddedSoFar => ({ added: r.added, skipped: r.skipped, alreadyPlanned: r.alreadyPlanned, dropped: r.dropped });
    try {
      const result = await addDraftToWeek(sb, {
        householdId: household.id,
        weekId: d.week.id,
        weekStart: d.week.week_start,
        today: todayIn(household.time_zone),
        slot,
        nights,
        fresh,
        savedByUrl: { ...s.savedByUrl, ...savedNow.current },
        onSaved: (url, mealId) => {
          savedNow.current = { ...savedNow.current, [url]: mealId };
          dispatch({ type: "saved", url, mealId });
        },
      });
      used.current = true;
      clearStored(household.id, d.week.week_start);
      // One note for every try, so Undo on This week takes off every dinner this draft added.
      markAdded(mergeAdded(soFar.current, noteOf(result)), d.week.week_start);
      router.replace(weekHref("/week"));
    } catch (e) {
      // The draft stays, and so does every recipe already saved: Try again adds the rest. A SaveFailedError also
      // comes when the week insert went in but its read-back did not finish (M2): what went in is said, with Undo.
      if (e instanceof SaveFailedError) {
        const merged = mergeAdded(soFar.current, noteOf(e.result));
        soFar.current = merged;
        setAddedSoFar(merged);
        setFailedDays(e.result.failed);
        // This week gets the Added line and Undo now, even if the person leaves; a later success restamps it (R1).
        if (merged.added.length > 0) markAdded(merged, d.week.week_start);
        // Nights that went in, or were found taken, show as planned, and the use line stops counting them (R2).
        if (changedWeek(noteOf(e.result))) void reload();
      } else {
        setFailedDays([]);
      }
      setSaveError(true);
      setSaving(false);
      usingNow.current = false;
    }
  }, [sb, household.id, household.time_zone, slot, router, weekHref, reload]);

  // ---------------------------------------------------------------------------------------------------------------
  // What the screen shows.
  const totals = useMemo(() => {
    if (!raw || !base) return { cents: 0, unpriced: 0, safeway: 0 };
    // `raw` is the list's own, so it carries the Safeway switch.
    const { items } = buildList({ ...raw, entries: [...raw.entries, ...drafted.map((meal) => ({ meal, servings: null }))] });
    return {
      cents: base.cost(drafted).cents,
      unpriced: items.filter((i) => !i.haveIt && i.estimateCents === null).length,
      safeway: safewayCounted(items),
    };
  }, [raw, base, drafted]);

  const state = screenState({
    hasSession: session !== null,
    hasData: !!data,
    weekError: error,
    offline,
    inputsFailed: (pool === null && poolFailed) || (listRaw === null && list.error),
    timedOut: waitedOut && !ready,
  });

  const weekMeals: WeekMeal[] = data?.weekMeals ?? [];
  const fixed: Fixed[] = base?.fixed ?? [];
  const open: Day[] = data
    ? openNights({ days, weekStart: data.week.week_start, today, weekMeals: data.weekMeals, slot })
    : [];

  return {
    state,
    days,
    /** The nights this draft keeps quick: as answered, else the busy ones. */
    busy: base?.busy ?? busy,
    foodUse,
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
    weekStart: data?.week.week_start ?? null,
    cost: { cents: totals.cents, unpriced: totals.unpriced, safeway: totals.safeway, pricing, exact: !!raw?.locationId && totals.safeway === 0 },
    offline,
    /** "Use this week" waits while new recipes are being found (P12). */
    canUse: session !== null && canUse(session),
    /** "Use this week". Runs once at a time; does nothing offline, while finding or with no dinner drafted. */
    use: addToWeek,
    saving,
    saveError,
    /** After a try that failed: the dinners that went in, and the error to show (none once its nights are gone). */
    saveNotice: saveNotice({ error: saveError, failed: failedDays, nights: session?.nights ?? [], soFar: addedSoFar }),
    tryAnother,
    leaveOpen,
    /** Nights still without a dinner once the search is over. */
    unfilled: session && session.newState !== "finding" ? nightsToFill(session).length : 0,
    /** Nights that kept a dinner of their own because too few new recipes were found for every night. */
    savedInstead: session ? savedInstead(session).length : 0,
    likes,
    lookAgain,
    retry,
  };
}
