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

/**
 * Words that describe a food without making it a different food: "baby spinach" is spinach. Chopped, sliced and
 * diced are not here: a row that still says "diced tomatoes" or "sliced peaches" is most likely a can or a jar.
 */
const DESCRIBERS: ReadonlySet<string> = new Set(
  ['fresh', 'baby', 'large', 'small', 'medium', 'ripe', 'organic', 'raw', 'shredded', 'grated', 'minced', 'boneless', 'skinless'].map(
    singular,
  ),
);

/** "Whole" describes milk or wheat bread; a whole chicken is not chicken thighs, and whole tomatoes come in a can. */
const WHOLE_ASIDE: ReadonlySet<Role> = new Set<Role>(['dairy', 'bakery']);

/** Shelf and freezer rows: covered only by the very same words, and never when the food is also sold fresh. */
const SHELF: ReadonlySet<Role> = new Set<Role>(['pantry', 'frozen']);

/**
 * Foods that come both fresh and in a can, a jar or a bag. "Tomatoes" in the kitchen are most likely fresh, so they
 * never take a shelf row ("tomatoes", canned) off the list: when in doubt it is bought.
 */
const FRESH_OR_SHELF: ReadonlySet<string> = new Set(
  [
    'tomatoes', 'corn', 'peaches', 'pears', 'pineapple', 'mango', 'cherries', 'berries', 'blueberries', 'strawberries',
    'raspberries', 'apricots', 'mushrooms', 'artichokes', 'beets', 'peppers', 'chilies', 'jalapenos', 'spinach', 'broccoli',
    'cauliflower', 'carrots', 'potatoes', 'onions', 'garlic', 'ginger', 'basil', 'thyme', 'oregano', 'rosemary', 'sage',
    'parsley', 'cilantro', 'dill', 'mint', 'bay', 'chives', 'salmon', 'tuna', 'chicken', 'shrimp', 'crab', 'coconut',
    'lemon', 'lime', 'okra', 'pumpkin', 'squash',
  ].map(singular),
);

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

/** The same food: both sides have the same words, in order, once DESCRIBERS are set aside (and "whole" too, on a dairy or bakery row only); never for an empty side. Any role. */
export function sameFood(food: string, item: { canonical: string; role: Role }): boolean {
  const wholeAside = WHOLE_ASIDE.has(item.role);
  const core = (s: string): string[] => words(s).filter((w) => !DESCRIBERS.has(w) && !(wholeAside && w === 'whole'));
  const a = core(food);
  const b = core(item.canonical);
  return a.length > 0 && a.length === b.length && a.every((w, i) => w === b[i]);
}

/** STRICT. sameFood; a pantry or frozen row needs the very same words, for a food that is not also sold fresh. */
export function coversItem(food: string, item: { canonical: string; role: Role }): boolean {
  if (!SHELF.has(item.role)) return sameFood(food, item);
  const key = foodKey(food);
  return key !== '' && key === foodKey(item.canonical) && !words(food).some((w) => FRESH_OR_SHELF.has(w));
}

/** Every one of `foods` that covers this list row, in `foods` order ([] usually). */
export function coveringFoods(foods: string[], item: { canonical: string; role: Role }): string[] {
  return foods.filter((f) => coversItem(f, item));
}

/** Every food name a dinner buys: ingredientNames(meal) (its lines, its vegetarian swap, foods swapped in for one person). */
export function mealLines(meal: Meal): string[] {
  return ingredientNames(meal);
}

/** Nobody's black pepper goes bad, so "peppers" here is always the vegetable, never the basic. */
const isBasicFood = (food: string): boolean => isBasic(food) && foodKey(food) !== 'pepper';

const QUANTITY = /^[\d½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞.,/\-–]+$/u;
/** Measures and containers written before a food in a recipe line ("2 tbsp", "1 can", "a pinch of"). */
const UNITS: ReadonlySet<string> = new Set([
  't', 'tsp', 'teaspoon', 'tbsp', 'tbs', 'tablespoon', 'c', 'cup', 'oz', 'ounce', 'fl', 'lb', 'pound', 'g', 'gram',
  'kg', 'kilogram', 'ml', 'milliliter', 'l', 'liter', 'litre', 'pint', 'pt', 'quart', 'qt', 'gallon', 'gal', 'can',
  'jar', 'pack', 'package', 'pkg', 'bag', 'box', 'bottle', 'container', 'bunch', 'clove', 'head', 'slice', 'stalk',
  'sprig', 'piece', 'stick', 'pinch', 'dash', 'handful', 'scoop',
]);
const isUnit = (token: string): boolean => {
  const u = token.toLowerCase().replace(/\.+$/, '');
  return UNITS.has(u) || (u.length > 2 && u.endsWith('s') && UNITS.has(u.slice(0, -1)));
};

/**
 * A recipe line as a food name: "1 tsp ground black pepper" → "ground black pepper", "1 (15 oz) can black beans,
 * drained" → "black beans, drained". Leading amounts, ranges and units go, and anything in brackets; the rest stays
 * as written. A canonical name comes back as it was, and so does a line that would be left with no words.
 */
export function foodLine(raw: string): string {
  const tokens = raw.normalize('NFC').replace(/\([^)]*\)/g, ' ').trim().split(/\s+/).filter(Boolean);
  let i = 0;
  let amount = false;
  while (i < tokens.length - 1) {
    const t = tokens[i].toLowerCase();
    const isAmount = QUANTITY.test(t);
    const isRange = (t === 'to' || t === 'or') && amount && QUANTITY.test(tokens[i + 1]);
    const isArticle = i === 0 && (t === 'a' || t === 'an');
    const isMeasure = (amount || i > 0) && (isUnit(t) || t === 'of');
    if (!(isAmount || isRange || isArticle || isMeasure)) break;
    amount ||= isAmount;
    i++;
  }
  return tokens.slice(i).join(' ');
}

/** The food part of a cleaned line, for telling a basic: "Pepper, to taste" → "Pepper". */
const isBasicLine = (line: string): boolean =>
  isBasic(line.split(',')[0].replace(/\b(?:to taste|as needed|for serving)\b.*$/i, ''));

/** Words around "pepper" that make it the spice: black, cayenne, lemon pepper, pepper flakes, salt and pepper. */
const SPICE_BEFORE: ReadonlySet<string> = new Set(
  ['black', 'white', 'cayenne', 'ground', 'lemon', 'salt', 'crushed', 'cracked', 'pink', 'aleppo', 'szechuan', 'sichuan'].map(singular),
);
const SPICE_AFTER: ReadonlySet<string> = new Set(['flake', 'powder']);

function isSpicePepper(w: string[], i: number): boolean {
  const before = w[i - 1] ?? '';
  const before2 = w[i - 2] ?? '';
  return (
    SPICE_BEFORE.has(before) ||
    SPICE_AFTER.has(w[i + 1] ?? '') ||
    (before === 'red' && before2 === 'crushed') ||
    (before === 'and' && before2 === 'salt')
  );
}

/** True when the line has this pepper food ("peppers", "red peppers") as the vegetable, not the spice. */
function hasFreshPepper(line: string, food: string): boolean {
  const w = words(line);
  const f = words(food);
  for (let end = f.length - 1; end < w.length; end++) {
    const fits = f.every((x, k) => w[end - f.length + 1 + k] === x);
    if (fits && !isSpicePepper(w, end)) return true;
  }
  return false;
}

/**
 * GENEROUS. Which of `foods` these lines use, in `foods` order. Lines may be canonical names or raw recipe text
 * ("1 tsp ground black pepper"): each goes through foodLine first. Then sharedIn with basics kept, except that a line
 * that is itself a basic ("black pepper", "olive oil") counts only for a basic food, and a pepper food never counts
 * the spice (cayenne, red pepper flakes, lemon pepper, salt and pepper). So butter still finds "unsalted butter", and
 * peppers and olives never find the pantry. The search cards (Task 5) call this with their raw lines.
 */
export function usesFoods(lines: string[], foods: string[]): string[] {
  const clean = lines.map(foodLine);
  const plain = clean.filter((l) => !isBasicLine(l));
  const found = new Set([
    ...sharedIn(plain, foods, { keepBasics: true }),
    ...sharedIn(clean.filter(isBasicLine), foods.filter(isBasicFood), { keepBasics: true }),
  ]);
  const isPepperFood = (f: string): boolean => !isBasicFood(f) && words(f).at(-1) === 'pepper';
  return foods.filter((f) => found.has(f) && (!isPepperFood(f) || plain.some((l) => hasFreshPepper(l, f))));
}

/** Fresh foods from these dinners' lines, vegetarian swaps and foods swapped in for one person, in the order given, each once by foodKey, none a chosen food covers, at most 8. */
export function recentFresh(meals: Meal[], chosen: string[]): string[] {
  const seen = new Set(chosen.map(foodKey));
  const out: string[] = [];
  for (const meal of meals) {
    const swappedIn = (meal.personChanges ?? []).flatMap((c) => (c.action === 'swap' && c.swap ? [c.swap] : []));
    const lines = [...meal.ingredients, ...(meal.vegSwap ? [meal.vegSwap] : []), ...swappedIn];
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
