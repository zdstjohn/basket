// Plan my week's scorer: picks a dinner for each open night with plain points. Pure: cost comes in as an argument,
// the clock is never read, nothing throws on empty input, and the same input always gives the same nights.
import type { QuickReason } from './busy';
import { ingredientNames, mealFlags, type Flag } from './flags';
import { hasChange, meatSkippers, swapCovers } from './scaling';
import type { Taste } from './tastes';
import type { Meal, Person } from './types';
import { cuisineOf, mainProtein, type Cuisine, type Protein } from './variety';
import { isRetired, lastHad, latestAnswer, summarize, type Dinner, type Verdict } from './verdicts';
import type { Day } from './weeks';

/**
 * A link compared without its hash, query-free trailing slash, case of the host, a leading `www.`, or http versus
 * https: also used by discover.ts.
 */
export function urlKey(url: string): string {
  const raw = url.trim();
  try {
    const u = new URL(raw);
    const path = u.search === '' && u.pathname.length > 1 ? u.pathname.replace(/\/+$/, '') : u.pathname;
    const protocol = u.protocol === 'http:' ? 'https:' : u.protocol;
    const host = u.host.replace(/^www\./, '');
    return `${protocol}//${host}${path === '/' && u.search === '' ? '' : path}${u.search}`;
  } catch {
    const noHash = raw.split('#')[0];
    return noHash.includes('?') ? noHash : noHash.replace(/\/+$/, '');
  }
}

/**
 * People who eat none of the dinner's meat or fish (same rule as lib/week/note.ts swapPeople) and whom the list buys
 * no main for (`swapCovers`: the vegetarian swap they have no change on, or a live swap of theirs that is a vegetarian
 * protein or replaces the vegetarian swap). [] for a meatless or everyone-vegetarian dinner.
 */
export function noSwapPeople(meal: Meal, people: Person[]): Person[] {
  return meatSkippers(meal, people).filter((p) => !swapCovers(meal, p, people));
}

export interface PlanCandidate {
  meal: Meal; // a new recipe's id is `new:${urlKey(url)}`
  sourceUrl: string | null; // a saved meal's source_url, a new recipe's page link
  regular: boolean; // meals.is_regular
  quick: QuickReason | null; // phase (b)'s rule, worked out by lib/plan
  minutes: number | null;
  foods: string[]; // fresh foods (singular words joined), pantry basics already removed
  isNew: boolean;
  loved: number; // lovedScore 0–5; 0 for saved meals
  taste?: Taste; // the picked kind of cooking a new recipe was found for
}

export interface Fixed { day: Day; meal: Meal | null /* null: a leftovers night */; sourceUrl: string | null; foods: string[] }

export type PointKey = 'all_liked' | 'most_liked' | 'favorite' | 'regular' | 'rested' | 'shares' | 'cost' | 'over_budget'
  | 'over_cushion' | 'wont_eat' | 'no_swap' | 'same_protein' | 'same_cuisine' | 'quick' | 'new' | 'use_up' | 'sale';

export interface Point {
  key: PointKey; points: number;
  foods?: string[]; day?: Day; people?: string[]; cents?: number;
  protein?: Protein; cuisine?: Cuisine; taste?: Taste; side?: 'before' | 'after'; quick?: QuickReason; lastHad?: string | null;
}

export const POINTS = {
  allLiked: 30, mostLiked: 20, favorite: 12, regular: 6, restedPerWeek: 1, restedMax: 8, restedNever: 4,
  share: 5, shareMax: 15, centsPerPoint: 300, centsPerPointLess: 100, overBudget: -10, overCushion: -40, wontEat: -8, wontEatMax: -16,
  noSwap: -50, noSwapNights: 1, sameProtein: -100, sameCuisine: -60, newBase: 10,
  costShortlist: 8, budgetTrades: 3, budgetStepCents: 100, restDays: 14, useUp: 8, useUpMax: 16, useUpLess: 30, useUpLessMax: 90, sale: 4, saleMax: 8,
} as const;

/** A dinner a kid chose for the week. `mealId` is a saved meal's id or a new recipe's `new:${urlKey(url)}`. */
export interface KidPick { personId: string; mealId: string }

/** Everything except what the draft session owns. */
export interface PlanBase {
  days: Day[]; open: Day[]; fixed: Fixed[]; busy: Day[]; pool: PlanCandidate[];
  people: Person[]; verdicts: Verdict[]; dinners: Dinner[]; today: string;
  budget: { targetCents: number; cushionCents: number };
  /** The week's list total with these dinners added to the fixed ones, and the foods on it with no price. */
  cost(extra: Meal[]): { cents: number; unpriced: ReadonlySet<string> };
  /** The use-it-up foods this dinner uses (lib/plan supplies it); absent: none. */
  usesUp?(meal: Meal): string[];
  /** Nights before today (lib/plan supplies them): their fixed dinners are eaten and take no use-it-up food. */
  pastNights?: Day[];
  /** The sale foods this dinner uses (lib/plan supplies it); absent: none. */
  onSale?(meal: Meal): string[];
  /** "As little as possible": what the household has counts for more than a favorite does, and so does money. */
  shopLess?: boolean;
  /** The kids' own choices: each is placed before anything else, and only the person's own Swap takes one off. */
  picks?: KidPick[];
}

/** Every night cooked gets a new recipe, busy ones too. */
export const ALL_NEW = 7;
export type NewCount = 0 | 1 | 2 | 3 | typeof ALL_NEW;

export interface PlanInput extends PlanBase {
  fresh: PlanCandidate[]; // new recipes ready to place, best first
  newCount: NewCount; // how many to mix in. Above 0, a night with no saved dinner left gets a new one too
  rejected: Partial<Record<Day, string[]>>; // meal ids Try another has passed over, per night
  leftOpen: Day[];
}

export type OpenWhy = 'none_quick' | 'none_left' | 'chosen';
export type Night =
  | { day: Day; kind: 'draft'; mealId: string; isNew: boolean; points: Point[]; addsCents: number | null; exhausted?: true }
  | { day: Day; kind: 'open'; why: OpenWhy };

// ---------------------------------------------------------------------------------------------------------------
// Working state

type Chosen = Map<Day, PlanCandidate>;

interface Ctx {
  input: PlanInput;
  cost(extra: PlanCandidate[]): { cents: number; unpriced: ReadonlySet<string> };
  running(c: PlanCandidate): boolean;
  noSwap(c: PlanCandidate): Person[];
  flags(c: PlanCandidate): Flag[];
  /** Fixed nights whose dinner has no swap for someone: they count toward the one-night limit. */
  fixedNoSwap: number;
  protein(m: Meal): Protein | null;
  cuisine(m: Meal): Cuisine | null;
  taste(m: Meal): Taste | null;
  usesUp(m: Meal): string[];
  onSale(m: Meal): string[];
}

function memo<K extends object, V>(f: (k: K) => V): (k: K) => V {
  const seen = new Map<K, V>();
  return (k) => {
    if (!seen.has(k)) seen.set(k, f(k));
    return seen.get(k) as V;
  };
}

/** One context per public call: answers are cached, and each distinct set of dinners is priced once. */
function context(input: PlanInput): Ctx {
  const prices = new Map<string, { cents: number; unpriced: ReadonlySet<string> }>();
  const flags = memo((c: PlanCandidate) => mealFlags(c.meal, input.people));
  const tastes = new Map(input.fresh.flatMap((c) => (c.taste ? [[c.meal.id, c.taste] as const] : [])));
  return {
    input,
    cost(extra) {
      const key = extra.map((c) => c.meal.id).sort().join('\u0000');
      let got = prices.get(key);
      if (!got) {
        got = input.cost(extra.map((c) => c.meal));
        prices.set(key, got);
      }
      return got;
    },
    running: memo((c: PlanCandidate) => runs(c, input, flags(c))),
    noSwap: memo((c: PlanCandidate) => noSwapPeople(c.meal, input.people)),
    flags,
    fixedNoSwap: input.fixed.filter((f) => f.meal !== null && noSwapPeople(f.meal, input.people).length > 0).length,
    protein: memo((m: Meal) => mainProtein(m)),
    cuisine: memo((m: Meal) => cuisineOf(m)),
    taste: (m: Meal) => tastes.get(m.id) ?? null,
    usesUp: memo((m: Meal) => input.usesUp?.(m) ?? []),
    onSale: memo((m: Meal) => input.onSale?.(m) ?? []),
  };
}

const DAY_MS = 86_400_000;
const dayNumber = (ymd: string): number => Math.floor(new Date(`${ymd}T00:00:00Z`).getTime() / DAY_MS);
const addDays = (ymd: string, n: number): string => {
  const t = new Date(`${ymd}T00:00:00Z`).getTime();
  return Number.isNaN(t) ? ymd : new Date(t + n * DAY_MS).toISOString().slice(0, 10);
};

// ---------------------------------------------------------------------------------------------------------------
// In the running

function onFixedNight(c: PlanCandidate, fixed: Fixed[]): boolean {
  const key = c.sourceUrl ? urlKey(c.sourceUrl) : null;
  return fixed.some((f) => f.meal !== null
    && (f.meal.id === c.meal.id || (key !== null && f.sourceUrl !== null && urlKey(f.sourceUrl) === key)));
}

function runs(c: PlanCandidate, input: PlanInput, flags: Flag[]): boolean {
  if (flags.some((f) => f.kind === 'allergy')) return false;
  if (c.meal.ingredients.length === 0) return false;
  if (onFixedNight(c, input.fixed)) return false;
  if (c.isNew) return true;
  if (isRetired(input.verdicts, c.meal.id)) return false;
  if (!c.meal.isFavorite) {
    const a = latestAnswer(input.verdicts, c.meal.id);
    if (!a) return false;
    const { liked, tried } = summarize(a);
    if (liked * 2 < tried) return false;
  }
  if (!c.regular) {
    const from = addDays(input.today, -POINTS.restDays);
    if (input.dinners.some((d) => d.mealId === c.meal.id && d.date >= from)) return false;
  }
  return true;
}

export function inRunning(c: PlanCandidate, input: PlanInput): boolean {
  return runs(c, input, mealFlags(c.meal, input.people));
}

// ---------------------------------------------------------------------------------------------------------------
// Points

export function total(points: Point[]): number {
  return points.reduce((sum, p) => sum + p.points, 0);
}

/** The meal's foods that go on the list: its lines, its vegetarian swap and foods swapped in for someone. */
const ownFoods = (c: PlanCandidate): string[] => ingredientNames(c.meal);

/** What this dinner adds to the week beside `others`, or null when one of its own foods has no price. */
function addsOf(ctx: Ctx, c: PlanCandidate, others: Chosen): { adds: number | null; week: number } {
  const rest = [...others.values()];
  const withIt = ctx.cost([...rest, c]);
  if (ownFoods(c).some((f) => withIt.unpriced.has(f))) return { adds: null, week: withIt.cents };
  return { adds: withIt.cents - ctx.cost(rest).cents, week: withIt.cents };
}

function neighbourMeal(ctx: Ctx, day: Day, others: Chosen): Meal | null {
  const fixed = ctx.input.fixed.find((f) => f.day === day);
  if (fixed) return fixed.meal; // a leftovers night (null) sets no rule
  return others.get(day)?.meal ?? null;
}

/**
 * The use-it-up foods `c` would use on `day` that no fixed night from today on and no earlier chosen night already
 * uses. A listed food is still in the fridge now, so a dinner already eaten this week never takes it.
 */
function usesUpHere(ctx: Ctx, c: PlanCandidate, day: Day, others: Chosen): string[] {
  if (!ctx.input.usesUp) return [];
  const mine = ctx.usesUp(c.meal);
  if (mine.length === 0) return [];
  const { days, fixed } = ctx.input;
  const taken = new Set<string>();
  const past = ctx.input.pastNights ?? [];
  for (const f of fixed) {
    if (f.meal && !past.includes(f.day)) for (const food of ctx.usesUp(f.meal)) taken.add(food);
  }
  const at = days.indexOf(day);
  for (const [d, o] of others) {
    const j = days.indexOf(d);
    if (j >= 0 && j < at) for (const food of ctx.usesUp(o.meal)) taken.add(food);
  }
  return mine.filter((f) => !taken.has(f));
}

function pointsFor(ctx: Ctx, c: PlanCandidate, day: Day, others: Chosen, withCost: boolean): Point[] {
  const { input } = ctx;
  const out: Point[] = [];
  const add = (p: Point): void => { if (p.points !== 0) out.push(p); };

  // Verdict, or the new-recipe points in its place.
  if (c.isNew) {
    add({ key: 'new', points: POINTS.newBase + Math.round(c.loved * 2) });
  } else {
    const a = latestAnswer(input.verdicts, c.meal.id);
    if (a) {
      const { liked, tried } = summarize(a);
      if (liked === tried) add({ key: 'all_liked', points: POINTS.allLiked });
      else if (liked * 2 >= tried) add({ key: 'most_liked', points: POINTS.mostLiked });
    } else if (c.meal.isFavorite) {
      add({ key: 'favorite', points: POINTS.favorite });
    }
  }

  if (c.regular) add({ key: 'regular', points: POINTS.regular });

  const had = lastHad(input.dinners, c.meal.id, input.today);
  if (had === null) {
    add({ key: 'rested', points: POINTS.restedNever, lastHad: null });
  } else {
    const weeks = Math.floor((dayNumber(input.today) - dayNumber(had)) / 7);
    const pts = Number.isFinite(weeks) ? Math.min(Math.max(weeks, 0) * POINTS.restedPerWeek, POINTS.restedMax) : 0;
    add({ key: 'rested', points: pts, lastHad: had });
  }

  // Shared fresh foods with each fixed dinner and each other chosen night.
  const mine = new Set(c.foods);
  const shared: string[] = [];
  let shareCount = 0;
  let shareDay: Day | undefined;
  for (const d of input.days) {
    const f = input.fixed.find((x) => x.day === d);
    const theirs = f ? (f.meal ? f.foods : []) : (d !== day ? others.get(d)?.foods ?? [] : []);
    const common = [...new Set(theirs)].filter((food) => mine.has(food));
    if (common.length === 0) continue;
    shareCount += common.length;
    shareDay ??= d;
    for (const food of c.foods) if (common.includes(food) && !shared.includes(food)) shared.push(food);
  }
  if (shareCount > 0) {
    add({ key: 'shares', points: Math.min(shareCount * POINTS.share, POINTS.shareMax), foods: shared.slice(0, 3), day: shareDay });
  }

  // Use it up: each food scores once a week. Fixed nights claim it first, then the earliest drafted night.
  const used = usesUpHere(ctx, c, day, others);
  if (used.length > 0) {
    const [each, max] = input.shopLess ? [POINTS.useUpLess, POINTS.useUpLessMax] : [POINTS.useUp, POINTS.useUpMax];
    add({ key: 'use_up', points: Math.min(used.length * each, max), foods: used });
  }

  // What's really on sale this week: every dinner that uses a sale food, not once a week. Only a nudge: it never
  // brings back an allergen dinner (runs) or a second no-swap night (limitNoSwap), and adds no request of its own.
  const sale = ctx.onSale(c.meal);
  if (sale.length > 0) add({ key: 'sale', points: Math.min(sale.length * POINTS.sale, POINTS.saleMax), foods: sale });

  if (withCost) {
    const { adds, week } = addsOf(ctx, c, others);
    if (adds !== null) add({ key: 'cost', points: -Math.round(adds / (input.shopLess ? POINTS.centsPerPointLess : POINTS.centsPerPoint)), cents: adds });
    const { targetCents, cushionCents } = input.budget;
    if (week > targetCents + cushionCents) add({ key: 'over_cushion', points: POINTS.overCushion });
    else if (week > targetCents) add({ key: 'over_budget', points: POINTS.overBudget });
  }

  // Won't eat: once per person, the first two count.
  let wontTotal = 0;
  for (const p of input.people) {
    const flag = ctx.flags(c).find((f) => f.kind === 'dislike' && f.people.some((o) => o.id === p.id) && !hasChange(c.meal, p, f.food));
    if (!flag) continue;
    const pts = wontTotal + POINTS.wontEat >= POINTS.wontEatMax ? POINTS.wontEat : 0;
    wontTotal += pts;
    out.push({ key: 'wont_eat', points: pts, people: [p.id], foods: [flag.found[0] ?? flag.food] });
  }

  const noSwap = ctx.noSwap(c);
  if (noSwap.length > 0) out.push({ key: 'no_swap', points: POINTS.noSwap, people: noSwap.map((p) => p.id) });

  // Variety with the night before and after, never across the week's ends.
  const i = input.days.indexOf(day);
  const protein = ctx.protein(c.meal);
  const cuisine = ctx.cuisine(c.meal);
  const taste = ctx.taste(c.meal);
  for (const [side, j] of [['before', i - 1], ['after', i + 1]] as const) {
    if (i < 0 || j < 0 || j >= input.days.length) continue;
    const n = neighbourMeal(ctx, input.days[j], others);
    if (!n) continue;
    if (protein !== null && ctx.protein(n) === protein) add({ key: 'same_protein', points: POINTS.sameProtein, protein, side });
    // Two picked tastes are told apart by name: Thai beside Chinese is a change, though both read as East Asian.
    const theirs = ctx.taste(n);
    if (taste !== null && theirs !== null) {
      if (taste === theirs) add({ key: 'same_cuisine', points: POINTS.sameCuisine, taste, side });
    } else if (cuisine !== null && ctx.cuisine(n) === cuisine) {
      add({ key: 'same_cuisine', points: POINTS.sameCuisine, cuisine, side });
    }
  }

  if (input.busy.includes(day) && c.quick !== null) out.push({ key: 'quick', points: 0, quick: c.quick });
  return out;
}

export function scoreNight(c: PlanCandidate, day: Day, chosen: ReadonlyMap<Day, PlanCandidate>, input: PlanInput): Point[] {
  const others: Chosen = new Map([...chosen].filter(([d]) => d !== day));
  return pointsFor(context(input), c, day, others, true);
}

// ---------------------------------------------------------------------------------------------------------------
// Picking

interface Scored { c: PlanCandidate; points: Point[]; total: number }

const byBest = (a: Scored, b: Scored): number =>
  b.total - a.total
  || (a.c.meal.name < b.c.meal.name ? -1 : a.c.meal.name > b.c.meal.name ? 1 : 0)
  || (a.c.meal.id < b.c.meal.id ? -1 : a.c.meal.id > b.c.meal.id ? 1 : 0);

const without = (chosen: Chosen, day: Day): Chosen => new Map([...chosen].filter(([d]) => d !== day));

/** Ranked by every other point, then only the best few are priced. Best first. */
function rank(ctx: Ctx, list: PlanCandidate[], day: Day, others: Chosen): Scored[] {
  const rough = list
    .map((c) => {
      const points = pointsFor(ctx, c, day, others, false);
      return { c, points, total: total(points) };
    })
    .sort(byBest)
    .slice(0, POINTS.costShortlist);
  return rough
    .map(({ c }) => {
      const points = pointsFor(ctx, c, day, others, true);
      return { c, points, total: total(points) };
    })
    .sort(byBest);
}

/** Saved meals, and for a new-recipe night the fresh ones too. One entry per meal id. */
function sourceFor(ctx: Ctx, withFresh: boolean): PlanCandidate[] {
  const seen = new Set<string>();
  const out: PlanCandidate[] = [];
  for (const c of [...ctx.input.pool, ...(withFresh ? ctx.input.fresh : [])]) {
    if (seen.has(c.meal.id)) continue;
    seen.add(c.meal.id);
    out.push(c);
  }
  return out;
}

/** What may take a night's dinner's place: with every night new, only another new recipe, so it stays with the picks. */
const placesOf = (ctx: Ctx, c: PlanCandidate): PlanCandidate[] =>
  (c.isNew && ctx.input.newCount === ALL_NEW ? ctx.input.fresh : sourceFor(ctx, c.isNew));

/** Candidates that could go on `day`: in the running, quick on a busy night, not on another night, not excluded. */
function eligible(ctx: Ctx, day: Day, others: Chosen, exclude: ReadonlySet<string>, source: PlanCandidate[]): PlanCandidate[] {
  const used = new Set([...others.values()].map((c) => c.meal.id));
  const busy = ctx.input.busy.includes(day);
  return source.filter((c) => !used.has(c.meal.id) && !exclude.has(c.meal.id) && ctx.running(c) && (!busy || c.quick !== null));
}

/** The week already holds its no-swap night: a fixed one or another drafted one. */
const holdsNoSwap = (ctx: Ctx, others: Chosen): boolean => {
  let n = ctx.fixedNoSwap;
  for (const c of others.values()) if (ctx.noSwap(c).length > 0) n++;
  return n >= POINTS.noSwapNights;
};

/** P10: no second no-swap night while another candidate is left for this one. */
function limitNoSwap(ctx: Ctx, list: PlanCandidate[], others: Chosen, keepLast: boolean): PlanCandidate[] {
  if (!holdsNoSwap(ctx, others)) return list;
  const rest = list.filter((c) => ctx.noSwap(c).length === 0);
  return rest.length > 0 || !keepLast ? rest : list;
}

/** `hasPick`: the night already holds a dinner, so a second no-swap night is never the only choice for it. */
function bestFor(
  ctx: Ctx, day: Day, others: Chosen, exclude: ReadonlySet<string>, source: PlanCandidate[], hasPick: boolean,
): PlanCandidate | null {
  const list = limitNoSwap(ctx, eligible(ctx, day, others, exclude, source), others, !hasPick);
  return rank(ctx, list, day, others)[0]?.c ?? null;
}

const isPick = (input: PlanInput, mealId: string): boolean => (input.picks ?? []).some((p) => p.mealId === mealId);

const rejectedOn = (input: PlanInput, day: Day): Set<string> => new Set(input.rejected[day] ?? []);

// ---------------------------------------------------------------------------------------------------------------
// Nights in and out

interface State {
  order: Day[]; // the open days, in week order
  chosen: Chosen;
  open: Map<Day, OpenWhy>;
  exhausted: Set<Day>;
  /** Draft nights whose meal is in neither the pool nor fresh: passed through untouched. */
  raw: Map<Day, Night>;
}

function find(ctx: Ctx, mealId: string): PlanCandidate | null {
  return ctx.input.pool.find((c) => c.meal.id === mealId) ?? ctx.input.fresh.find((c) => c.meal.id === mealId) ?? null;
}

function stateOf(ctx: Ctx, nights: Night[]): State {
  const s: State = { order: [], chosen: new Map(), open: new Map(), exhausted: new Set(), raw: new Map() };
  const at = new Map(nights.map((n) => [n.day, n]));
  for (const d of ctx.input.days) {
    const n = at.get(d);
    if (!n) continue;
    s.order.push(d);
    if (n.kind === 'open') { s.open.set(d, n.why); continue; }
    const c = find(ctx, n.mealId);
    if (!c) { s.raw.set(d, n); continue; }
    s.chosen.set(d, c);
    if (n.exhausted) s.exhausted.add(d);
  }
  return s;
}

function hasAlternative(ctx: Ctx, s: State, day: Day, extra: ReadonlySet<string>): boolean {
  const c = s.chosen.get(day);
  if (!c) return false;
  const exclude = new Set([...rejectedOn(ctx.input, day), ...extra, c.meal.id]);
  const others = without(s.chosen, day);
  return limitNoSwap(ctx, eligible(ctx, day, others, exclude, placesOf(ctx, c)), others, false).length > 0;
}

/** The final pass: points against the final neighbours, what each dinner adds, and `exhausted` rechecked. */
function finish(ctx: Ctx, s: State, extraRejected: Partial<Record<Day, string[]>> = {}): Night[] {
  return s.order.map((day): Night => {
    const why = s.open.get(day);
    if (why) return { day, kind: 'open', why };
    const raw = s.raw.get(day);
    const c = s.chosen.get(day);
    if (raw || !c) return raw ?? { day, kind: 'open', why: 'none_left' };
    const others = without(s.chosen, day);
    const night: Night = {
      day,
      kind: 'draft',
      mealId: c.meal.id,
      isNew: c.isNew,
      points: pointsFor(ctx, c, day, others, true),
      addsCents: addsOf(ctx, c, others).adds,
    };
    if (s.exhausted.has(day) && !hasAlternative(ctx, s, day, new Set(extraRejected[day] ?? []))) night.exhausted = true;
    return night;
  });
}

// ---------------------------------------------------------------------------------------------------------------
// planWeek and its steps

/**
 * New recipes on the nights no saved dinner could take, whatever the count: the best pairing of a night and a recipe
 * first, and quick nights before the rest, so a quick recipe is not spent on a night with time.
 */
function fillOpenIn(ctx: Ctx, s: State, kept: ReadonlySet<Day>): void {
  const { input } = ctx;
  for (;;) {
    let best: { day: Day; c: PlanCandidate; busy: boolean; total: number } | null = null;
    for (const day of s.order) {
      const why = s.open.get(day);
      if (!why || why === 'chosen' || kept.has(day)) continue;
      const list = limitNoSwap(ctx, eligible(ctx, day, s.chosen, rejectedOn(input, day), input.fresh), s.chosen, true);
      const top = rank(ctx, list, day, s.chosen)[0];
      if (!top) continue;
      const busy = input.busy.includes(day);
      if (!best || (busy && !best.busy) || (busy === best.busy && top.total > best.total)) best = { day, c: top.c, busy, total: top.total };
    }
    if (!best) return;
    s.open.delete(best.day);
    s.chosen.set(best.day, best.c);
  }
}

/**
 * The kids' picks, on the nights they suit best. The slow ones choose first, as they can't have a quick night. One the
 * person has swapped away never comes back, and one that can't be had any more (an allergy since) is left out.
 */
function placePicks(ctx: Ctx, s: State): void {
  const { input } = ctx;
  const gone = new Set(Object.values(input.rejected).flat());
  const picks = [...new Set((input.picks ?? []).map((p) => p.mealId))].flatMap((id) => {
    const c = gone.has(id) ? null : find(ctx, id);
    return c && ctx.running(c) ? [c] : [];
  });
  for (const c of [...picks.filter((p) => p.quick === null), ...picks.filter((p) => p.quick !== null)]) {
    if ([...s.chosen.values()].some((o) => o.meal.id === c.meal.id)) continue;
    let best: { day: Day; total: number } | null = null;
    for (const day of s.order) {
      if (s.open.has(day) || s.chosen.has(day)) continue;
      if (input.busy.includes(day) && c.quick === null) continue;
      const t = total(pointsFor(ctx, c, day, s.chosen, false));
      if (!best || t > best.total) best = { day, total: t };
    }
    if (best) s.chosen.set(best.day, c);
  }
}

/**
 * A new recipe on every night that has none yet, the best pairing of a night and a recipe first, busy nights before the
 * rest. Only the new ones, the kids' picks and the week's own count as neighbors: the rest beneath are on their way out. A night
 * nothing new fits (a busy one with no quick recipe) keeps its saved pick.
 */
function fillAllIn(ctx: Ctx, s: State, kept: ReadonlySet<Day>): void {
  const { input } = ctx;
  for (;;) {
    const news: Chosen = new Map([...s.chosen].filter(([, c]) => c.isNew || isPick(input, c.meal.id)));
    let best: { day: Day; c: PlanCandidate; busy: boolean; total: number } | null = null;
    for (const day of s.order) {
      const why = s.open.get(day);
      if (kept.has(day) || s.raw.has(day) || why === 'chosen' || news.has(day)) continue;
      const list = limitNoSwap(ctx, eligible(ctx, day, news, rejectedOn(input, day), input.fresh), news, why !== undefined);
      const top = rank(ctx, list, day, news)[0];
      if (!top) continue;
      const busy = input.busy.includes(day);
      if (!best || (busy && !best.busy) || (busy === best.busy && top.total > best.total)) best = { day, c: top.c, busy, total: top.total };
    }
    if (!best) return;
    s.open.delete(best.day);
    s.chosen.set(best.day, best.c);
    s.exhausted.delete(best.day);
  }
}

function placeNewIn(ctx: Ctx, s: State, kept: ReadonlySet<Day> = new Set()): void {
  const { input } = ctx;
  if (input.newCount <= 0 || input.fresh.length === 0) return;
  if (input.newCount === ALL_NEW) return fillAllIn(ctx, s, kept);
  fillOpenIn(ctx, s, kept);
  let count = [...s.chosen.values()].filter((c) => c.isNew).length;
  const used = new Set([...s.chosen.values()].map((c) => c.meal.id));
  for (const f of input.fresh) {
    if (count >= input.newCount) break;
    if (used.has(f.meal.id) || !ctx.running(f)) continue;
    // P10: a no-swap dinner is allowed only when no other candidate exists, and every night here already holds a pick.
    if (ctx.noSwap(f).length > 0) continue;
    let best: { day: Day; total: number } | null = null;
    for (const day of s.order) {
      const cur = s.chosen.get(day);
      if (!cur || cur.isNew || kept.has(day) || isPick(input, cur.meal.id)) continue;
      if (input.busy.includes(day) && f.quick === null) continue;
      if (rejectedOn(input, day).has(f.meal.id)) continue;
      const others = without(s.chosen, day);
      const t = total(pointsFor(ctx, cur, day, others, true));
      if (!best || t < best.total) best = { day, total: t };
    }
    if (!best) continue;
    s.chosen.set(best.day, f);
    s.exhausted.delete(best.day);
    used.add(f.meal.id);
    count++;
  }
}

function budgetIn(ctx: Ctx, s: State, frozen: ReadonlySet<Day>): Day[] {
  const { input } = ctx;
  const limit = input.budget.targetCents + input.budget.cushionCents;
  const swapped: Day[] = [];
  for (let trades = 0; trades < POINTS.budgetTrades; trades++) {
    if (ctx.cost([...s.chosen.values()]).cents <= limit) break;
    let priciest: { day: Day; adds: number } | null = null;
    for (const day of s.order) {
      const c = s.chosen.get(day);
      if (!c || frozen.has(day) || isPick(input, c.meal.id)) continue;
      const { adds } = addsOf(ctx, c, without(s.chosen, day));
      if (adds !== null && (!priciest || adds > priciest.adds)) priciest = { day, adds };
    }
    if (!priciest) break;
    const { day, adds } = priciest;
    const cur = s.chosen.get(day) as PlanCandidate;
    const others = without(s.chosen, day);
    const exclude = new Set([...rejectedOn(input, day), cur.meal.id]);
    const list = limitNoSwap(ctx, eligible(ctx, day, others, exclude, placesOf(ctx, cur)), others, false);
    const pick = rank(ctx, list, day, others).find((x) => {
      const a = addsOf(ctx, x.c, others).adds;
      return a !== null && a <= adds - POINTS.budgetStepCents;
    });
    if (!pick) break;
    s.chosen.set(day, pick.c);
    s.exhausted.delete(day);
    if (!swapped.includes(day)) swapped.push(day);
  }
  return swapped;
}

/** One entry per `open` day, in week order. Nights in `keep` that are still open, and whose meal is still in the running, stay. */
export function planWeek(input: PlanInput, keep: Night[] = []): Night[] {
  return planWeekTraded(input, keep).nights;
}

/** `planWeek`, and the new recipes (meal ids) its own budget step traded away, so the session can spend them. */
export function planWeekTraded(input: PlanInput, keep: Night[] = []): { nights: Night[]; traded: string[] } {
  const ctx = context(input);
  const s: State = {
    order: input.days.filter((d) => input.open.includes(d)),
    chosen: new Map(),
    open: new Map(),
    exhausted: new Set(),
    raw: new Map(),
  };
  const kept = new Set<Day>();

  // 1. Nights left open.
  for (const d of s.order) if (input.leftOpen.includes(d)) s.open.set(d, 'chosen');

  // 2. Kept nights.
  for (const k of keep) {
    if (!s.order.includes(k.day)) continue;
    if (k.kind === 'open') {
      if (k.why === 'chosen' && input.leftOpen.includes(k.day)) kept.add(k.day);
      continue;
    }
    if (s.open.has(k.day) || s.chosen.has(k.day)) continue;
    const c = find(ctx, k.mealId);
    if (!c || !ctx.running(c)) continue;
    if (input.busy.includes(k.day) && c.quick === null) continue;
    if ([...s.chosen.values()].some((o) => o.meal.id === c.meal.id)) continue;
    s.chosen.set(k.day, c);
    if (k.exhausted) s.exhausted.add(k.day);
    kept.add(k.day);
  }

  // 3–4. The kids' picks, then the rest: busy nights first, then the others, each in week order.
  const unkept = s.order.some((d) => !s.open.has(d) && !s.chosen.has(d));
  placePicks(ctx, s);
  const todo = s.order.filter((d) => !s.open.has(d) && !s.chosen.has(d));
  const busyFirst = [...todo.filter((d) => input.busy.includes(d)), ...todo.filter((d) => !input.busy.includes(d))];
  const pool = sourceFor(ctx, false);
  for (const day of busyFirst) {
    const pick = bestFor(ctx, day, s.chosen, rejectedOn(input, day), pool, false);
    if (pick) { s.chosen.set(day, pick); continue; }
    const slow = input.busy.includes(day) && pool.some((c) => c.quick === null && ctx.running(c));
    s.open.set(day, slow ? 'none_quick' : 'none_left');
  }

  // 5. New recipes, unless every night was kept.
  if (unkept) placeNewIn(ctx, s, kept);

  // 6. Money.
  const before = [...s.chosen.values()].filter((c) => c.isNew).map((c) => c.meal.id);
  budgetIn(ctx, s, kept);
  const after = new Set([...s.chosen.values()].map((c) => c.meal.id));

  // 7. Final pass.
  return { nights: finish(ctx, s), traded: before.filter((id) => !after.has(id)) };
}

/** Places fresh candidates on the open nights, then until `newCount` new-recipe nights exist, never on a night in `frozen`; touches no other night. */
export function placeNew(input: PlanInput, nights: Night[], frozen: Day[] = []): Night[] {
  const ctx = context(input);
  const s = stateOf(ctx, nights);
  placeNewIn(ctx, s, new Set(frozen));
  return finish(ctx, s);
}

/**
 * The week's new recipes traded between their nights, so that no kind of cooking and no main protein is had two nights
 * running when that can be done. The best of every order, moving as few as it can; a busy night only takes a quick one.
 * Nights in `frozen` stay.
 */
export function spreadOut(input: PlanInput, nights: Night[], frozen: Day[] = []): Night[] {
  const ctx = context(input);
  const s = stateOf(ctx, nights);
  const move = s.order.filter((d) => s.chosen.get(d)?.isNew && !frozen.includes(d));
  if (move.length < 2) return nights;
  const own = move.map((d) => s.chosen.get(d) as PlanCandidate);
  const fits = (c: PlanCandidate, d: Day): boolean =>
    (!input.busy.includes(d) || c.quick !== null) && !rejectedOn(input, d).has(c.meal.id);
  const clash = (a: Meal | null, b: Meal | null): number => {
    if (!a || !b) return 0;
    const [ta, tb] = [ctx.taste(a), ctx.taste(b)];
    const cuisine = ta !== null && tb !== null ? ta === tb : ctx.cuisine(a) !== null && ctx.cuisine(a) === ctx.cuisine(b);
    return (cuisine ? POINTS.sameCuisine : 0) + (ctx.protein(a) !== null && ctx.protein(a) === ctx.protein(b) ? POINTS.sameProtein : 0);
  };
  const at: Chosen = new Map(s.chosen);
  const cost = (): number => input.days.slice(1).reduce((sum, d, i) => sum - clash(neighbourMeal(ctx, input.days[i], at), neighbourMeal(ctx, d, at)), 0);
  let best = { clashes: cost(), moved: 0, order: own };
  if (best.clashes === 0) return nights;
  const order: PlanCandidate[] = [];
  const left = new Set(own);
  const go = (moved: number): void => {
    const i = order.length;
    if (i === move.length) {
      const clashes = cost();
      if (clashes < best.clashes || (clashes === best.clashes && moved < best.moved)) best = { clashes, moved, order: [...order] };
      return;
    }
    for (const c of own) {
      if (!left.has(c) || !fits(c, move[i])) continue;
      left.delete(c);
      order.push(c);
      at.set(move[i], c);
      go(moved + (c === own[i] ? 0 : 1));
      order.pop();
      left.add(c);
    }
  };
  go(0);
  if (best.order === own) return nights;
  move.forEach((d, i) => {
    if (best.order[i] !== own[i]) s.exhausted.delete(d);
    s.chosen.set(d, best.order[i]);
  });
  return finish(ctx, s);
}

/** At most `budgetTrades` trades on draft nights not in `frozen`, while the week is past target + cushion. */
export function budgetPass(input: PlanInput, nights: Night[], frozen: Day[]): { nights: Night[]; swapped: Day[] } {
  const ctx = context(input);
  const s = stateOf(ctx, nights);
  const swapped = budgetIn(ctx, s, new Set(frozen));
  return { nights: finish(ctx, s), swapped };
}

/** Re-picks `day` only, with its current meal added to `rejected[day]`. With nothing else left, keeps the pick and sets `exhausted`. */
export function tryAnother(input: PlanInput, nights: Night[], day: Day): Night[] {
  const ctx = context(input);
  const s = stateOf(ctx, nights);
  const cur = s.chosen.get(day);
  if (!cur) return finish(ctx, s);
  const others = without(s.chosen, day);
  const exclude = new Set([...rejectedOn(input, day), cur.meal.id]);
  // A saved dinner that stood in for a new one gives way to a new one first.
  const instead = input.newCount === ALL_NEW && !cur.isNew ? bestFor(ctx, day, others, exclude, input.fresh, true) : null;
  const pick = instead ?? bestFor(ctx, day, others, exclude, placesOf(ctx, cur), true);
  if (pick) {
    s.chosen.set(day, pick);
    s.exhausted.delete(day);
  } else {
    s.exhausted.add(day);
  }
  return finish(ctx, s, { [day]: [cur.meal.id] });
}
