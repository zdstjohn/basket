// What a drafted week costs: the same list /list shows after "Use this week", built by `buildList` from the same
// inputs, with the drafted dinners added at the household's own servings. No arithmetic of our own.
import { ingredientNames } from '@/lib/domain/flags';
import { listTotals, normFood } from '@/lib/domain/list';
import { ORGANIC_ROLES } from '@/lib/domain/organic';
import { scaleMeal } from '@/lib/domain/scaling';
import type { Meal } from '@/lib/domain/types';
import { matchDue } from '@/lib/list/match-requests';
import type { PlanBase } from '@/lib/domain/plan';
import { buildList, type ListInputs } from '@/lib/useWeekList';

/** The list's inputs with these dinners added as planned nights (servings null: the household's own). */
const withDinners = (raw: ListInputs, extra: Meal[]): ListInputs =>
  extra.length === 0 ? raw : { ...raw, entries: [...raw.entries, ...extra.map((meal) => ({ meal, servings: null }))] };

function costOf(raw: ListInputs, extra: Meal[], build: typeof buildList): { cents: number; unpriced: Set<string> } {
  const { items } = build(withDinners(raw, extra));
  const missing = new Set(items.filter((i) => !i.haveIt && i.estimateCents === null).map((i) => i.canonical));
  // The list keys foods by `normFood`; the scorer compares a meal's own names as written. Both spellings go in,
  // so a dinner with an unpriced food is never read as costing only its priced ones.
  const unpriced = new Set(missing);
  for (const meal of [...raw.entries.map((e) => e.meal), ...extra]) {
    for (const name of ingredientNames(meal)) if (missing.has(normFood(name))) unpriced.add(name);
  }
  return { cents: listTotals(items).totalCents, unpriced };
}

/** The list total with these dinners added (servings null), exactly as /list will show it after "Use this week". */
export function weekCost(raw: ListInputs, extra: Meal[]): { cents: number; unpriced: Set<string> } {
  return costOf(raw, extra, buildList);
}

/** The scorer's cost function, memoised by the sorted meal ids. A new `raw` means a new function. `build` is a test seam. */
export function costFn(raw: ListInputs, build: typeof buildList = buildList): PlanBase['cost'] {
  const seen = new Map<string, { cents: number; unpriced: Set<string> }>();
  return (extra) => {
    const key = extra.map((m) => m.id).sort().join('\u0000');
    let got = seen.get(key);
    if (!got) {
      got = costOf(raw, extra, build);
      seen.set(key, got);
    }
    return got;
  };
}

type Items = ReturnType<typeof buildList>['items'];

const organicOf = (raw: ListInputs, items: Items): Set<string> =>
  new Set(raw.preferOrganic === true ? items.filter((i) => i.store === 'fred_meyer' && ORGANIC_ROLES.has(i.role)).map((i) => i.canonical) : []);

/** The foods "Prefer organic" applies to, built as useWeekList builds them. Empty when the switch is off. */
export function organicFor(raw: ListInputs, meals: Meal[]): Set<string> {
  if (raw.preferOrganic !== true) return new Set();
  return organicOf(raw, buildList(withDinners(raw, meals)).items);
}

/** Fred Meyer foods of these dinners whose search is due (matchDue, with the organic set), in list order; [] with no store. */
export function foodsToPrice(raw: ListInputs, meals: Meal[], now: number = Date.now()): { foods: string[]; organic: Set<string> } {
  const locationId = raw.locationId ?? null;
  if (!locationId || meals.length === 0) return { foods: [], organic: new Set() };
  const { items } = buildList(withDinners(raw, meals));
  const organic = organicOf(raw, items);
  const theirs = new Set(meals.flatMap((m) => scaleMeal(m, raw.people).map((l) => l.canonical)));
  const have = new Map((raw.matches ?? []).filter((m) => m.locationId === locationId).map((m) => [m.canonical, m]));
  const choice = new Map((raw.choices ?? []).map((c) => [c.canonical, c]));
  const foods = items
    .filter((i) => i.store === 'fred_meyer' && !i.haveIt && theirs.has(i.canonical))
    .filter((i) => matchDue(have.get(i.canonical), choice.get(i.canonical), now, organic))
    .map((i) => i.canonical);
  return { foods, organic };
}

/** What the usual breakfasts and lunchboxes add to the list total, in cents: the list with them minus the list without. */
export function extraCost(raw: ListInputs): number {
  if (!raw.extra || raw.extra.length === 0) return 0;
  const withExtra = listTotals(buildList(raw).items).totalCents;
  const without = listTotals(buildList({ ...raw, extra: [] }).items).totalCents;
  return Math.max(0, withExtra - without);
}
