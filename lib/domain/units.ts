import type { Quantity } from './types';

const G_PER_OZ = 28.349523125;
const G_PER_LB = 453.59237;
const ML_PER_TSP = 4.92892159;
const ML_PER_TBSP = 14.78676478;
const ML_PER_FLOZ = 29.5735296;
const ML_PER_CUP = 236.5882365;
const ML_PER_PINT = 473.176473;
const ML_PER_QUART = 946.352946;
const ML_PER_GALLON = 3785.411784;

const MASS: Record<string, number> = {
  g: 1, gr: 1, gram: 1, grams: 1,
  kg: 1000, kilogram: 1000, kilograms: 1000,
  oz: G_PER_OZ, ounce: G_PER_OZ, ounces: G_PER_OZ,
  lb: G_PER_LB, lbs: G_PER_LB, pound: G_PER_LB, pounds: G_PER_LB,
};

const VOLUME: Record<string, number> = {
  ml: 1, milliliter: 1, milliliters: 1,
  l: 1000, liter: 1000, liters: 1000, litre: 1000, litres: 1000,
  tsp: ML_PER_TSP, teaspoon: ML_PER_TSP, teaspoons: ML_PER_TSP,
  tbsp: ML_PER_TBSP, tablespoon: ML_PER_TBSP, tablespoons: ML_PER_TBSP, tbs: ML_PER_TBSP, tbl: ML_PER_TBSP, tblsp: ML_PER_TBSP,
  'fl oz': ML_PER_FLOZ, floz: ML_PER_FLOZ, 'fluid ounce': ML_PER_FLOZ, 'fluid ounces': ML_PER_FLOZ,
  cup: ML_PER_CUP, cups: ML_PER_CUP, c: ML_PER_CUP,
  pint: ML_PER_PINT, pints: ML_PER_PINT, pt: ML_PER_PINT,
  quart: ML_PER_QUART, quarts: ML_PER_QUART, qt: ML_PER_QUART,
  gallon: ML_PER_GALLON, gallons: ML_PER_GALLON, gal: ML_PER_GALLON,
};

/** Count-unit aliases mapped to their singular form; undefined = bare number. */
const COUNT: Record<string, string | undefined> = {
  '': undefined, each: undefined, whole: undefined,
  can: 'can', cans: 'can',
  jar: 'jar', jars: 'jar',
  pack: 'pack', packs: 'pack',
  package: 'package', packages: 'package', pkg: 'package',
  bunch: 'bunch', bunches: 'bunch',
  clove: 'clove', cloves: 'clove',
  head: 'head', heads: 'head',
  slice: 'slice', slices: 'slice',
};

/** Recipes write "Tbsps", "lbs.", "c.", "fl.oz": lower-case, dots become spaces, spaces squeezed. */
const tidyUnit = (unit: string): string => unit.toLowerCase().replace(/\./g, ' ').replace(/\s+/g, ' ').trim();

const known = (u: string): boolean => Object.hasOwn(MASS, u) || Object.hasOwn(VOLUME, u) || Object.hasOwn(COUNT, u);

/** The table spelling of a unit: the tidy form, else the tidy form without a trailing "s" ("tbsps", "ozs"). */
function unitKey(unit: string): string {
  // One letter is only known by its original case ("T" tablespoon, "t" teaspoon), so decide before lower-casing.
  // A bare "#" is a pound: units always follow a number here, and "#10 can" is not a bare "#".
  const raw = unit.trim().replace(/\.+$/, '');
  if (raw === 'T') return 'tbsp';
  if (raw === 't') return 'tsp';
  if (raw === '#') return 'lb';
  const u = tidyUnit(unit);
  if (known(u) || u.length < 3 || !u.endsWith('s')) return u;
  const singular = u.slice(0, -1);
  return known(singular) ? singular : u;
}

export function toQuantity(amount: number, unit: string): Quantity | null {
  const u = unitKey(unit);
  if (Object.hasOwn(MASS, u)) return { amount: amount * MASS[u], kind: 'mass', base: 'g' };
  if (Object.hasOwn(VOLUME, u)) return { amount: amount * VOLUME[u], kind: 'volume', base: 'ml' };
  if (Object.hasOwn(COUNT, u)) {
    const countUnit = COUNT[u];
    return countUnit === undefined
      ? { amount, kind: 'count', base: 'each' }
      : { amount, kind: 'count', base: 'each', countUnit };
  }
  return null;
}

export function addQuantities(a: Quantity, b: Quantity): Quantity | null {
  if (a.kind !== b.kind || a.base !== b.base) return null;
  if (a.kind === 'count' && a.countUnit !== b.countUnit) return null;
  return { ...a, amount: a.amount + b.amount };
}

const num = (n: number): string => n.toFixed(1).replace(/\.0$/, '');

export function formatQuantity(q: Quantity): string {
  if (q.kind === 'mass') {
    return q.amount < G_PER_LB
      ? `${num(q.amount / G_PER_OZ)} oz`
      : `${num(q.amount / G_PER_LB)} lb`;
  }
  if (q.kind === 'volume') {
    const steps: [string, number, boolean][] = [
      ['gallon', ML_PER_GALLON, true],
      ['cup', ML_PER_CUP, true],
      ['tbsp', ML_PER_TBSP, false],
    ];
    for (const [label, ml, plural] of steps) {
      if (q.amount >= ml) {
        const n = num(q.amount / ml);
        return `${n} ${label}${plural && n !== '1' ? 's' : ''}`;
      }
    }
    return `${num(q.amount / ML_PER_TSP)} tsp`;
  }
  const note = noteOf(q);
  if (note !== null) return note;
  if (!q.countUnit) return num(q.amount);
  return `${num(q.amount)} ${countWord(q.countUnit, q.amount)}`;
}

/** Sizes a recipe counts by ("1 large" onion): they say which one, not a unit. */
export const SIZE_WORDS: ReadonlySet<string> = new Set(['large', 'medium', 'small', 'extra large', 'extra-large']);
/** "14 ounce can": the amount is the can's weight, not how many cans. */
const WEIGHED_CAN = /^(oz|ounces?|lbs?|pounds?|g|grams?)[ -](?:cans?|jars?|packages?|pkg|bags?|boxe?s?|bottles?|containers?)$/;

/** A unit already written in the plural ("servings", "cups", "slices") is not made plural twice. */
const isPlural = (unit: string): boolean => /[^su]s$/.test(unit) && !/(ss|is)$/.test(unit);
const singularUnit = (unit: string): string => (/(?:ch|sh|x|z|ss|o)es$/.test(unit) ? unit.slice(0, -2) : /ies$/.test(unit) ? `${unit.slice(0, -3)}y` : unit.slice(0, -1));

/** The unit in the form the number wants: "clove" or "cloves", "serving" or "servings"; a plural unit is never made plural twice. */
export function countUnitWord(unit: string, many: boolean): string {
  if (SIZE_WORDS.has(unit) || NOTES.has(unit)) return unit; // "2 large", never "2 larges" or "2 to tastes"
  if (isPlural(unit)) return many ? unit : singularUnit(unit);
  return many ? (/(ch|sh|s|x|z)$/.test(unit) ? `${unit}es` : `${unit}s`) : unit;
}

const countWord = (unit: string, amount: number): string => countUnitWord(unit, num(amount) !== '1');

/** Like toQuantity, but never drops a line: unknown units become a named count. */
export function quantityOrCount(amount: number, unit: string): Quantity {
  const weighed = WEIGHED_CAN.exec(tidyUnit(unit));
  return (
    toQuantity(amount, weighed ? weighed[1] : unit) ?? {
      amount,
      kind: 'count',
      base: 'each',
      countUnit: tidyUnit(unit),
    }
  );
}

/** Counts round up to whole numbers of at least 1 (you buy whole onions); weights and volumes keep their decimals. */
export function roundUpCount(q: Quantity): Quantity {
  return q.kind === 'count' ? { ...q, amount: Math.max(1, Math.ceil(q.amount - 1e-9)) } : q;
}

/** For showing: counts round up to whole numbers (you buy whole onions); other units read as usual. */
export function formatQuantityRoundedUp(q: Quantity): string {
  return formatQuantity(roundUpCount(q));
}

/** Notes that are never counted: "to taste", never "2 to taste". */
const NOTES = new Set(['to taste', 'as needed', 'garnish', 'for garnish', 'for serving']);
const VAGUE = new Set([...NOTES, 'pinch', 'pinches', 'dash', 'dashes', 'sprinkle', 'splash', 'drizzle']);

/** The words of a note that takes no number ("to taste"), or null for an amount. */
export const noteOf = (q: Quantity): string | null => (q.kind === 'count' && q.countUnit !== undefined && NOTES.has(q.countUnit) ? q.countUnit : null);

/** A count whose "unit" is really a note ("to taste", "a pinch"): it never needs buying on its own. */
export function isVague(q: Quantity): boolean {
  return q.kind === 'count' && q.countUnit !== undefined && VAGUE.has(q.countUnit);
}

/** What a row needs, in kitchen words: "2.4 tsp + to taste", "1 + 7.1 oz". A lone "1 to taste" reads as "to taste". */
export function formatNeed(parts: Quantity[]): string {
  return parts
    .map((p) => (isVague(p) && p.amount === 1 && p.countUnit ? p.countUnit : formatQuantity(p)))
    .join(' + ');
}

// Kitchen rounding.
const CUP_PARTS = [0, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4, 1];

const nearest = (x: number, step: number): number => Math.round(x / step) * step;

function nearestCups(cups: number): number {
  const whole = Math.floor(cups);
  let best = whole;
  for (const part of CUP_PARTS) {
    const c = whole + part;
    if (Math.abs(c - cups) < Math.abs(best - cups)) best = c;
  }
  return best;
}

/** Rounds an amount the way a cook measures it; `Qty` then prints it with real fractions. */
export function kitchenQty(q: Quantity): Quantity {
  const a = q.amount;
  if (isVague(q) || !Number.isFinite(a) || a <= 0) return q;
  if (q.kind === 'mass') {
    if (a >= G_PER_LB) return { ...q, amount: nearest(a / G_PER_LB, 0.25) * G_PER_LB };
    const oz = a / G_PER_OZ;
    const r = oz < 4 ? Math.max(0.5, nearest(oz, 0.5)) : Math.round(oz);
    return { ...q, amount: r * G_PER_OZ };
  }
  if (q.kind === 'volume') {
    if (a >= ML_PER_CUP / 4) return { ...q, amount: nearestCups(a / ML_PER_CUP) * ML_PER_CUP };
    if (a >= ML_PER_TBSP) return { ...q, amount: nearest(a / ML_PER_TBSP, 0.5) * ML_PER_TBSP };
    return { ...q, amount: Math.max(1 / 8, nearest(a / ML_PER_TSP, 0.25)) * ML_PER_TSP };
  }
  return { ...q, amount: a < 1 ? Math.max(0.25, nearest(a, 0.25)) : nearest(a, 0.5) };
}

/**
 * What a family needs of a food, as the list and the dinner's page show it: whole things ("2 onions", never 1.9) and
 * the measures a kitchen has ("½ cup", never "7.6 tbsp"). For showing only: packages and prices use the exact amount.
 */
export const shownNeed = (q: Quantity): Quantity => (q.kind === 'count' ? roundUpCount(q) : kitchenQty(q));
