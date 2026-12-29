// Plan my week's input: the live week, its leftovers nights and its busy nights, turned into what the scorer reads.
// The pantry basics and the quick rule for saved meals are applied here, so lib/domain/plan.ts stays pure.
import type { RecipeDraft } from '@/lib/ai/schemas';
import { toFacts, toMeal } from '@/lib/db/queries/meals';
import type { MealRow, WeekMeal } from '@/lib/db/rows';
import { urlKey, type Fixed, type PlanBase, type PlanCandidate } from '@/lib/domain/plan';
import type { Meal, Person, Role } from '@/lib/domain/types';
import type { Dinner, Verdict } from '@/lib/domain/verdicts';
import { dinnerDate, type Day } from '@/lib/domain/weeks';
import { words } from '@/lib/domain/words';
import { lovedScore } from '@/lib/recipes/search/loved';
import { isBasic } from '@/lib/recipes/search/overlap';
import type { RecipeOption } from '@/lib/recipes/search/provider';
import { mealQuick, optionQuick } from '@/lib/recipes/search/quick';
import { saleFoodsUsed } from '@/lib/sales/dinners';
import { mealLines, usesFoods } from '@/lib/use-up/match';

/** The kinds of food that go off within the week: a dinner sharing one of these with another saves food. */
export const FRESH_ROLES: ReadonlySet<Role> = new Set<Role>(['produce', 'dairy', 'meat', 'fish', 'bakery', 'frozen', 'veg_protein']);

const DAYS: readonly Day[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const isDay = (d: string): d is Day => (DAYS as readonly string[]).includes(d);

/** The days still to come (tonight included) with nothing in `slot`, cooked or leftovers. */
export function openNights(o: { days: Day[]; weekStart: string; today: string; weekMeals: WeekMeal[]; slot: string }): Day[] {
  const taken = new Set(o.weekMeals.filter((r) => r.slot === o.slot).map((r) => r.day));
  return o.days.filter((d) => dinnerDate(o.weekStart, d) >= o.today && !taken.has(d));
}

/** The nights already planned in `slot`. A leftovers night is taken but buys and rules nothing; a meal that did not load is left out. */
export function fixedNights(weekMeals: WeekMeal[], meals: Map<string, MealRow>, slot: string): Fixed[] {
  return weekMeals.flatMap((r): Fixed[] => {
    if (r.slot !== slot || !isDay(r.day)) return [];
    const row = meals.get(r.meal_id);
    if (!row) return [];
    if (r.leftover_of) return [{ day: r.day, meal: null, sourceUrl: null, foods: [] }];
    const meal = toMeal(row);
    return [{ day: r.day, meal, sourceUrl: row.source_url, foods: freshFoods(meal) }];
  });
}

/** The meal's fresh foods, each as its singular words ("bell peppers" → "bell pepper"), basics left out, once each. */
export function freshFoods(meal: Meal): string[] {
  const out: string[] = [];
  for (const line of meal.ingredients) {
    if (!FRESH_ROLES.has(line.role) || isBasic(line.canonical)) continue;
    const food = words(line.canonical).join(' ');
    if (food !== '' && !out.includes(food)) out.push(food);
  }
  return out;
}

export function rowCandidate(row: MealRow): PlanCandidate {
  const meal = toMeal(row);
  return {
    meal,
    sourceUrl: row.source_url,
    regular: row.is_regular,
    quick: mealQuick(row),
    minutes: toFacts(row).totalMinutes,
    foods: freshFoods(meal),
    isNew: false,
    loved: 0,
  };
}

/** A drafted new recipe as a meal. Nobody's changes yet: those are made after it is saved. */
export function draftMeal(draft: RecipeDraft, id: string): Meal {
  return {
    id,
    name: draft.name,
    baseServings: draft.baseServings,
    ingredients: draft.ingredients,
    vegSwap: draft.vegSwap,
    everyoneVegetarian: false,
    isFavorite: false,
    personChanges: [],
  };
}

export function newCandidate(option: RecipeOption, draft: RecipeDraft): PlanCandidate {
  const meal = draftMeal(draft, `new:${urlKey(option.url)}`);
  return {
    meal,
    sourceUrl: option.url,
    regular: false,
    quick: optionQuick(option),
    minutes: draft.totalMinutes,
    foods: freshFoods(meal),
    isNew: true,
    loved: lovedScore(option),
    ...(option.taste ? { taste: option.taste } : {}),
  };
}

/** The day "had lately" counts back from: today, or the planned week's first day when that is still to come. */
export const judgedFrom = (weekStart: string, today: string): string => (weekStart > today ? weekStart : today);

export function planBase(o: {
  days: Day[]; weekStart: string; today: string; slot: string; weekMeals: WeekMeal[]; weekMealRows: Map<string, MealRow>;
  pool: MealRow[]; people: Person[]; verdicts: Verdict[]; dinners: Dinner[]; busy: Day[];
  budget: { targetCents: number; cushionCents: number }; cost: PlanBase['cost'];
  /** The week's use-it-up foods; absent or empty: Plan my week favours none. */
  useUp?: string[];
  /** This week's headline sale foods the household buys (planSaleFoods); absent or empty: none. */
  saleFoods?: string[];
}): PlanBase {
  const fixed = fixedNights(o.weekMeals, o.weekMealRows, o.slot)
    .filter((f) => o.days.includes(f.day))
    .sort((a, b) => o.days.indexOf(a.day) - o.days.indexOf(b.day));
  const useUp = o.useUp ?? [];
  const saleFoods = o.saleFoods ?? [];
  const onFixed = new Set(o.weekMeals.filter((r) => r.slot === o.slot && isDay(r.day) && o.days.includes(r.day)).map((r) => r.meal_id));
  // This week's dinners come from the week alone. The two are read separately: with the dates back first, a dinner just
  // added would leave the draft as "had lately" while its night still looked open, and the draft would reshuffle.
  const weekDates = new Set(o.days.map((d) => dinnerDate(o.weekStart, d)));
  return {
    days: o.days,
    open: openNights(o),
    fixed,
    busy: o.busy,
    pool: o.pool.filter((r) => !onFixed.has(r.id)).map(rowCandidate),
    people: o.people,
    verdicts: o.verdicts,
    dinners: o.dinners.filter((d) => !weekDates.has(d.date)),
    // Next week is judged from its own first day, so a dinner planned for later this week counts as had by then.
    today: judgedFrom(o.weekStart, o.today),
    budget: o.budget,
    cost: o.cost,
    ...(useUp.length > 0
      ? {
        usesUp: (meal: Meal) => usesFoods(mealLines(meal), useUp),
        pastNights: o.days.filter((d) => dinnerDate(o.weekStart, d) < o.today),
      }
      : {}),
    ...(saleFoods.length > 0 ? { onSale: (meal: Meal) => saleFoodsUsed(mealLines(meal), saleFoods) } : {}),
  };
}
