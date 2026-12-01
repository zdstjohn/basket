// Use it up: the foods the household wants to use before they go bad, matched two ways.
// Strict (coversItem) decides what is not bought, so when in doubt it says no and the food stays on the list.
// Generous (usesFoods) only finds dinners worth a look, so a loose match costs nothing.
import { toMeal } from '@/lib/db/queries/meals';
import type { MealRow } from '@/lib/db/rows';
import { cleanFood } from '@/lib/domain/families';
import { ingredientNames } from '@/lib/domain/flags';
import { normFood } from '@/lib/domain/list';
import type { Meal, Role } from '@/lib/domain/types';
import { isRetired, orderFavorites, type Verdict } from '@/lib/domain/verdicts';
import type { Day } from '@/lib/domain/weeks';
import { singular, words } from '@/lib/domain/words';
import { isBasic, sharedIn } from '@/lib/recipes/search/overlap';
import { USE_UP_COPY } from './words';

export const MAX_USE_UP = 12;
export const RECENT_MAX = 8;

/** How many foods the search link types in, and how long that text may be. */
const SEARCH_FOODS = 3;
const SEARCH_CHARS = 80;

/** Words that describe a food without making it a different food: "baby spinach" is spinach. */
const DESCRIBERS: ReadonlySet<string> = new Set(
  [
    'fresh', 'baby', 'large', 'small', 'medium', 'ripe', 'organic', 'raw', 'chopped', 'sliced', 'diced', 'shredded',
    'grated', 'minced', 'boneless', 'skinless',
  ].map(singular),
);

/** "Whole" describes milk or wheat bread, but a whole chicken is not chicken thighs. */
const WHOLE_MATTERS: ReadonlySet<Role> = new Set<Role>(['meat', 'fish']);

/** Shelf and freezer foods are not what goes bad, so a use-it-up food never takes them off the list. */
const NEVER_COVERED: ReadonlySet<Role> = new Set<Role>(['pantry', 'frozen']);

/** The kinds of food the "From your recent lists" taps offer. */
const RECENT_ROLES: ReadonlySet<Role> = new Set<Role>(['produce', 'dairy', 'meat', 'fish', 'bakery', 'veg_protein']);

/** cleanFood(typed.normalize('NFC')): trimmed, spaces collapsed, lower case; null when empty or over 40 characters. */
export function cleanUseUp(typed: string): string | null {
  return cleanFood(typed.normalize('NFC'));
}

/** The food's singular words joined: "Bell Peppers" and "bell pepper" share one key; "2%" has key "". */
export function foodKey(food: string): string {
  return words(food).join(' ');
}

/** STRICT. False for a pantry or frozen row. Otherwise true when both sides have the same words, in order, once DESCRIBERS are set aside (and "whole" too, except on a meat or fish row); never for an empty side. */
export function coversItem(food: string, item: { canonical: string; role: Role }): boolean {
  if (NEVER_COVERED.has(item.role)) return false;
  const keepWhole = WHOLE_MATTERS.has(item.role);
  const core = (s: string): string[] => words(s).filter((w) => !DESCRIBERS.has(w) && (keepWhole || w !== 'whole'));
  const a = core(food);
  const b = core(item.canonical);
  return a.length > 0 && a.length === b.length && a.every((w, i) => w === b[i]);
}

/** Every one of `foods` that covers this list row, in `foods` order ([] usually). */
export function coveringFoods(foods: string[], item: { canonical: string; role: Role }): string[] {
  return foods.filter((f) => coversItem(f, item));
}

/** Every food name a dinner buys: ingredientNames(meal) (its lines, its vegetarian swap, foods swapped in for one person). */
export function mealLines(meal: Meal): string[] {
  return ingredientNames(meal);
}

/** GENEROUS. Which of `foods` these lines use: sharedIn(lines, foods, { keepBasics: true }). */
export function usesFoods(lines: string[], foods: string[]): string[] {
  return sharedIn(lines, foods, { keepBasics: true });
}

/** Fresh foods from these dinners' lines and vegetarian swaps, in the order given, each once by foodKey, none a chosen food covers, at most 8. */
export function recentFresh(meals: Meal[], chosen: string[]): string[] {
  const seen = new Set(chosen.map(foodKey));
  const out: string[] = [];
  for (const meal of meals) {
    const lines = [...meal.ingredients, ...(meal.vegSwap ? [meal.vegSwap] : [])];
    for (const { canonical, role } of lines) {
      if (out.length >= RECENT_MAX) return out;
      if (!RECENT_ROLES.has(role) || isBasic(canonical)) continue;
      const food = normFood(canonical);
      const key = foodKey(food);
      if (!key || seen.has(key)) continue;
      if (chosen.some((c) => coversItem(c, { canonical: food, role }))) continue;
      seen.add(key);
      out.push(food);
    }
  }
  return out;
}

export interface UseUpDinner {
  row: MealRow;
  used: string[];
}

/** Saved dinners that use ≥ 1 food (usesFoods(mealLines(toMeal(row)), foods)), most used first, ties in orderFavorites order. Drops: no ingredients, retired. Allergen dinners stay (owner Q1). `used` is in `foods` order. */
export function rankByUse(rows: MealRow[], foods: string[], verdicts: Verdict[]): UseUpDinner[] {
  if (foods.length === 0) return [];
  const kept = rows.flatMap((row): UseUpDinner[] => {
    if (!Array.isArray(row.ingredients) || row.ingredients.length === 0 || isRetired(verdicts, row.id)) return [];
    const used = usesFoods(mealLines(toMeal(row)), foods);
    return used.length > 0 ? [{ row, used }] : [];
  });
  const usedBy = new Map(kept.map((d) => [d.row, d.used]));
  // orderFavorites is stable and the sort below is stable, so a tie keeps the favorites order.
  return orderFavorites(kept.map((d) => d.row), verdicts)
    .map((row) => ({ row, used: usedBy.get(row) ?? [] }))
    .sort((a, b) => b.used.length - a.used.length);
}

/** What tapping Add does with `typed`: null (empty, or no letters: nothing happens), { say } (a repeat, or the list is full), or { food } to save. */
export function checkAdd(foods: string[], typed: string): { food: string } | { say: string } | null {
  const food = cleanUseUp(typed);
  if (food === null) return null;
  const key = foodKey(food);
  if (!key) return null;
  if (foods.some((f) => foodKey(f) === key)) return { say: USE_UP_COPY.repeat };
  if (foods.length >= MAX_USE_UP) return { say: USE_UP_COPY.full };
  return { food };
}

/** /week/add?day=…&slot=…&q=… with the first foods joined by spaces, as many as fit in 80 characters (at most 3). */
export function searchHref(o: { day: Day; slot: string; foods: string[] }): string {
  let q = '';
  for (const food of o.foods.slice(0, SEARCH_FOODS)) {
    const next = q ? `${q} ${food}` : food;
    if (next.length > SEARCH_CHARS) break;
    q = next;
  }
  const enc = encodeURIComponent;
  return `/week/add?day=${enc(o.day)}&slot=${enc(o.slot)}&q=${enc(q)}`;
}
