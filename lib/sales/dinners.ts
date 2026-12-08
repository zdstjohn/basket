// What a saved dinner really saves at this week's sales (family phase d). Pure: no database, no React.
// A sale food is named only for a line that is that food (saleFoodsUsed), and dollars count only for a strict match (sameFood) and an exact need:
// exact pounds for a by-the-pound food, at least half a package (then whole packages, at most 8) otherwise, and
// never for a pantry basic. A spoonful is named and never counted.
import { toMeal } from '@/lib/db/queries/meals';
import type { MealRow } from '@/lib/db/rows';
import { normFood } from '@/lib/domain/list';
import { ORGANIC_ROLES } from '@/lib/domain/organic';
import { packagesExact, packagesNeeded, POUND } from '@/lib/domain/packages';
import { moneyOf, type Sale } from '@/lib/domain/sales';
import { scaleMeal, type ScaledLine } from '@/lib/domain/scaling';
import type { Person, Quantity, Role } from '@/lib/domain/types';
import { isRetired, orderFavorites, type Verdict } from '@/lib/domain/verdicts';
import { isBasic } from '@/lib/recipes/search/overlap';
import { words } from '@/lib/domain/words';
import { coversItem, foodKey, foodLine, mealLines, sameFood, usesFoods } from '@/lib/use-up/match';
import { BASKET, basketEntry, roleOf } from './basket';

/** More packages than this means the size was misread: the food is named, never counted. */
export const MAX_PACKAGES = 8;
/** Under this many cents off, a sale is not worth a headline (aboutWords says nothing under 50¢ too). */
const HEADLINE_CENTS = 50;

/** A sale worth a line on a card, the week line or a plan point (P8): not a pantry basic, and at least 50¢ off. */
export function isHeadline(sale: Sale): boolean {
  return !isBasic(sale.food) && sale.offCents >= HEADLINE_CENTS;
}

/** The sales the week line (salesLine) and search cards (onSaleLine) may name: headline, and the kind the household buys. */
export function headlineSales(sales: Sale[]): Sale[] {
  return sales.filter((s) => isHeadline(s) && !s.kindMiss);
}

const BASKET_FOODS: readonly string[] = BASKET.map((b) => b.food);

/** The `avoid` words of a basket food, as singular words. */
const avoidOf = (food: string): ReadonlySet<string> => new Set(words((basketEntry(food)?.avoid ?? []).join(' ')));

/**
 * Which of `foods` (sale foods) these lines really use, in `foods` order (I1). Each line is matched against every basket
 * food too, so a longer basket food claims its line first ("coconut milk", "sweet potatoes", "cherry tomatoes" are not
 * milk, potatoes or tomatoes), and a line with one of the food's own `avoid` words ("almond milk", "grape tomatoes",
 * "bread crumbs") never counts for it. usesFoods alone is generous; a sale claim is not.
 */
export function saleFoodsUsed(rawLines: string[], foods: string[]): string[] {
  if (foods.length === 0) return [];
  // "jalapeño" is the basket's "jalapeno", and "half & half" is its "half and half".
  const lines = rawLines.map((l) => l.normalize('NFD').replace(/\p{M}/gu, '').replace(/&/g, ' and '));
  const all = [...new Set([...BASKET_FOODS, ...foods])];
  const wanted = new Set(foods);
  const found = new Set<string>();
  for (const line of lines) {
    const lineWords = words(foodLine(line));
    for (const food of usesFoods([line], all)) {
      if (!wanted.has(food)) continue;
      const avoid = avoidOf(food);
      if (lineWords.some((w) => avoid.has(w))) continue;
      found.add(food);
    }
  }
  return foods.filter((f) => found.has(f));
}

export interface Skip {
  alwaysHave: string[];
  useUp: string[];
}

/** The household does not buy this food this week: it is always on hand, or a use-up food covers it. */
export function skipFood(food: string, skip: Skip): boolean {
  const key = foodKey(food);
  if (skip.alwaysHave.some((a) => foodKey(a) === key)) return true;
  const item = { canonical: food, role: roleOf(food) };
  return skip.useUp.some((u) => foodKey(u) === key || coversItem(u, item));
}

export interface SavingPart {
  food: string;
  cents: number;
  /** Pounds (one decimal) when `weight`, else whole packages. */
  amount: number;
  weight: boolean;
}
export interface Saving {
  cents: number;
  foods: string[];
  parts: SavingPart[];
}

interface Bucket {
  sale: Sale;
  canonical: string;
  parts: Quantity[];
}

/**
 * The part a sale saves for these needs, or null when the need is not exact enough to count. Uses the sale's own
 * product (moneyOf, I2), and none when another product of the household's kind costs less per unit today.
 */
function partFor(b: Bucket): SavingPart | null {
  const { sale, canonical, parts } = b;
  const money = moneyOf(sale);
  if (!money) return null;
  const { row, offCents } = money;
  if (row.soldBy === 'WEIGHT') {
    const pounds = packagesExact(canonical, parts, POUND);
    if (!(pounds > 0)) return null;
    return { food: sale.food, cents: Math.round(pounds * offCents), amount: Math.round(pounds * 10) / 10, weight: true };
  }
  const exact = packagesExact(canonical, parts, row.size);
  if (!(exact >= 0.5)) return null;
  const count = packagesNeeded(canonical, parts, row.size);
  if (count > MAX_PACKAGES) return null;
  return { food: sale.food, cents: count * offCents, amount: count, weight: false };
}

/** What one dinner's lines save at these sales (P2, P21, P23). `names` is mealLines(meal). */
export function mealSaving(o: { lines: ScaledLine[]; names: string[]; sales: Sale[]; skip: Skip; current: boolean }): Saving {
  const { lines, names, sales, skip, current } = o;
  const named = new Set(saleFoodsUsed(names, sales.map((s) => s.food)).filter((f) => !skipFood(f, skip)));

  const groups = new Map<string, { canonical: string; role: Role; parts: Quantity[] }>();
  for (const l of lines) {
    const key = normFood(l.canonical);
    const g = groups.get(key);
    if (g) g.parts.push(l.qty);
    else groups.set(key, { canonical: key, role: l.role, parts: [l.qty] });
  }

  const always = new Set(skip.alwaysHave.map(normFood));
  // Two wordings of one sale food ("chicken thighs", "boneless chicken thighs") count as one need, never twice.
  const buckets = new Map<Sale, Bucket>();
  for (const g of groups.values()) {
    const sale = sales.find((s) => sameFood(s.food, g));
    if (!sale || !current) continue;
    if (skipFood(sale.food, skip) || always.has(g.canonical) || sale.kindMiss) continue;
    if (isBasic(g.canonical) || isBasic(sale.food)) continue;
    const b = buckets.get(sale);
    if (b) b.parts.push(...g.parts);
    else buckets.set(sale, { sale, canonical: g.canonical, parts: [...g.parts] });
  }

  const parts: SavingPart[] = [];
  for (const b of buckets.values()) {
    const part = partFor(b);
    if (!part) continue;
    parts.push(part);
    named.add(part.food);
  }
  return {
    cents: parts.reduce((sum, p) => sum + p.cents, 0),
    foods: sales.map((s) => s.food).filter((f, i, all) => named.has(f) && all.indexOf(f) === i),
    parts,
  };
}

export interface SaleDinner {
  row: MealRow;
  saving: Saving;
}

/** Saved dinners that use a sale food: most cents first, then most foods, then favorites order. Drops: no ingredients, retired. Allergen dinners stay (owner Q1). */
export function saleDinners(rows: MealRow[], people: Person[], sales: Sale[], skip: Skip, verdicts: Verdict[], current: boolean): SaleDinner[] {
  if (sales.length === 0) return [];
  const kept = rows.flatMap((row): SaleDinner[] => {
    if (!Array.isArray(row.ingredients) || row.ingredients.length === 0 || isRetired(verdicts, row.id)) return [];
    const meal = toMeal(row);
    const saving = mealSaving({ lines: scaleMeal(meal, people), names: mealLines(meal), sales, skip, current });
    return saving.foods.length > 0 ? [{ row, saving }] : [];
  });
  const savingOf = new Map(kept.map((d) => [d.row, d.saving]));
  // orderFavorites is stable and so is the sort below, so a tie keeps the favorites order.
  return orderFavorites(kept.map((d) => d.row), verdicts)
    .map((row) => ({ row, saving: savingOf.get(row) as Saving }))
    .sort((a, b) => b.saving.cents - a.saving.cents || b.saving.foods.length - a.saving.foods.length);
}

/** Search cards: the headline sale foods (of the household's kind) these lines use; raw recipe lines are fine. */
export function saleFoodsIn(lines: string[], sales: Sale[]): string[] {
  return saleFoodsUsed(lines, headlineSales(sales).map((s) => s.food));
}

/** Plan my week: headline sales of the household's kind that it does not skip and that are the cheapest way to buy the food (moneyOf, I2). */
export function planSaleFoods(sales: Sale[], skip: Skip): string[] {
  return headlineSales(sales)
    .filter((s) => moneyOf(s) !== null && !skipFood(s.food, skip))
    .map((s) => s.food);
}

/** For bestForFood: a Prefer-organic household buys organic for the kinds of food organic applies to. */
export function organicFirstFor(preferOrganic: boolean): (food: string) => boolean {
  return (food) => preferOrganic && ORGANIC_ROLES.has(roleOf(food));
}
