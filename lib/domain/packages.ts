import { eachGrams, eachGramsKnown, gramsPerMl, pieceGrams } from './density';
import { fitsFood, storeFoodName } from './food-match';
import { isNonFoodCategory } from './non-food';
import { isOrganic } from './organic';
import type { Quantity, Role } from './types';
import { isVague } from './units';

export interface Candidate {
  upc: string;
  name: string;
  brand: string | null;
  sizeText: string;
  size: Quantity | null;
  soldBy: 'UNIT' | 'WEIGHT';
  regularCents: number;
  promoCents: number | null;
  imageUrl: string | null;
  relevant: boolean;
  inStock: boolean;
  /** Kroger's categories for the product; missing on a search saved before they were kept. */
  categories?: string[];
}
export interface Offer {
  candidate: Candidate;
  count: number;
  unitCents: number;
  totalCents: number;
  onSale: boolean;
  approx: boolean;
  /** Several are needed and nothing says how many this product holds, so the count is a guess to check. */
  unsure?: boolean;
}
export interface Recommendation {
  pick: Offer | null;
  options: Offer[];
  cheapestUpc: string | null;
  usualMissing: boolean;
}

const G_PER_LB = 453.59237;
/** One pound: the size a by-the-pound product is priced per. */
export const POUND: Quantity = { amount: G_PER_LB, kind: 'mass', base: 'g' };
const MATCHED_LIMIT = 5;
const UNMATCHED_LIMIT = 3;
const OPTIONS_LIMIT = 5;

/** Count units that add nothing to what you buy. */
const NOTHING = new Set(['clove', 'cloves', 'slice', 'slices', 'sprig', 'sprigs', 'leaf', 'leaves', 'stalk', 'stalks', 'serving', 'servings']);
/** Count units that are whole packages (singular or plural). */
const CONTAINERS = new Set(
  ['can', 'jar', 'pack', 'package', 'bunch', 'head', 'bottle', 'bag', 'box', 'carton', 'loaf', 'container', 'packet', 'envelope']
    .flatMap((u) => [u, `${u}s`, `${u}es`]),
);

const clampCount = (n: number): number => Math.min(99, Math.max(1, Math.ceil(n - 1e-9)));
const validCount = (n: number | null | undefined): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 99;

/** An amount expressed in the other kinds of quantity, via density and typical item weight. */
function convert(canonical: string, amount: number, from: Quantity['kind'], to: Quantity['kind']): number {
  if (from === to) return amount;
  const gpm = gramsPerMl(canonical);
  const grams = from === 'mass' ? amount : from === 'volume' ? amount * gpm : amount * eachGrams(canonical);
  return to === 'mass' ? grams : to === 'volume' ? grams / gpm : grams / eachGrams(canonical);
}

/** Packages of `size` that one part of a recipe needs (fractional); 0 when it adds nothing. */
function partNeeds(canonical: string, rawPart: Quantity, size: Quantity | null): number {
  // A dozen is twelve plain items.
  const dozens = rawPart.kind === 'count' && (rawPart.countUnit === 'dozen' || rawPart.countUnit === 'dozens');
  const part: Quantity = dozens ? { amount: rawPart.amount * 12, kind: 'count', base: 'each' } : rawPart;
  if (isVague(part)) return 0;
  const unit = part.countUnit;
  if (part.kind === 'count' && unit !== undefined) {
    const piece = pieceGrams(canonical, unit);
    if (piece !== null && size) return convert(canonical, part.amount * piece, 'mass', size.kind) / size.amount;
    if (NOTHING.has(unit)) return 0;
    if (CONTAINERS.has(unit)) return part.amount;
  }
  if (!size) return 0;
  if (part.kind === 'count' && size.kind !== 'count') {
    // A plain count against a weight or volume package only counts when we know what one item weighs (I2).
    const each = eachGramsKnown(canonical);
    if (each === null) return 0;
    return convert(canonical, part.amount * each, 'mass', size.kind) / size.amount;
  }
  return convert(canonical, part.amount, part.kind, size.kind) / size.amount;
}

/**
 * True when some part is a count of more than one ("7 dragonfruit") that can't be set against this package, because
 * the food's weight or the package's size is unknown. packagesNeeded still answers 1 then, which may be too few.
 */
export function countUnsure(canonical: string, parts: Quantity[], size: Quantity | null): boolean {
  return parts.some((p) => {
    if (p.kind !== 'count' || isVague(p) || p.amount <= 1) return false;
    const unit = p.countUnit;
    if (unit !== undefined && (NOTHING.has(unit) || CONTAINERS.has(unit))) return false;
    return size === null || (size.kind !== 'count' && partNeeds(canonical, p, size) === 0);
  });
}

/** The exact packages (fractional) these parts need: packagesNeeded's sum before rounding; 0 when nothing counts. */
export function packagesExact(canonical: string, parts: Quantity[], size: Quantity | null): number {
  let sum = 0;
  for (const p of parts) {
    const n = partNeeds(canonical, p, size);
    if (Number.isFinite(n) && n > 0) sum += n;
  }
  return sum;
}

/** Whole packages (or pounds, for a by-the-pound size of 1 lb) to buy, 1 to 99. */
export function packagesNeeded(canonical: string, parts: Quantity[], size: Quantity | null): number {
  return clampCount(packagesExact(canonical, parts, size));
}

/**
 * The candidates worth choosing among: the first five relevant ones, else the first three of all. A product filed
 * under health, beauty, household or pharmacy is never among them: no match is better than that match.
 */
export function poolOf(candidates: Candidate[]): Candidate[] {
  const food = candidates.filter((c) => !isNonFoodCategory(c.categories));
  const relevant = food.filter((c) => c.relevant);
  return relevant.length > 0 ? relevant.slice(0, MATCHED_LIMIT) : food.slice(0, UNMATCHED_LIMIT);
}

export function offerFor(canonical: string, parts: Quantity[], c: Candidate, count?: number | null): Offer {
  const weight = c.soldBy === 'WEIGHT';
  const size = weight ? POUND : c.size;
  const typed = validCount(count);
  const n = typed ? count : packagesNeeded(canonical, parts, size);
  const unitCents = c.promoCents ?? c.regularCents;
  return {
    candidate: c,
    count: n,
    unitCents,
    totalCents: n * unitCents,
    onSale: c.promoCents !== null && c.promoCents > 0 && c.promoCents < c.regularCents,
    approx: weight,
    ...(!typed && countUnsure(canonical, parts, size) ? { unsure: true } : {}),
  };
}

export function recommend(
  canonical: string,
  parts: Quantity[],
  candidates: Candidate[],
  /** preferOrganic: among products in stock, organic ones come first ("Prefer organic", for the kinds it applies to). */
  /** role: the kind of food, so a product from another aisle is never picked for it (it stays an option). */
  /** avoid: products someone in the family is allergic to; one is picked only when there is no other. */
  opts: { chosenUpc?: string | null; count?: number | null; preferOrganic?: boolean; role?: Role; avoid?: (c: Candidate) => boolean } = {},
): Recommendation {
  const chosenUpc = opts.chosenUpc || null;
  const food = storeFoodName(canonical);
  // "2 cans" of green chiles are not in the produce aisle, whatever kind of food the recipe called them.
  const role = opts.role && parts.some((p) => p.countUnit === 'can' || p.countUnit === 'jar') ? 'pantry' : opts.role;
  const right = (c: Candidate): boolean => role === undefined || fitsFood(c, food, role);
  // The right kind of food first, so five of another kind can't push it out of the five compared.
  const fits = new Set(candidates.filter((c) => c.relevant && right(c)));
  const pool = poolOf([...fits, ...candidates.filter((c) => !fits.has(c))]);
  const wrong = (o: Offer): number => Number(!fits.has(o.candidate));
  const rank = new Map(candidates.map((c, i) => [c.upc, i]));
  const organicFirst = opts.preferOrganic === true;
  const cheapest = (a: Offer, b: Offer): number =>
    Number(b.candidate.inStock) - Number(a.candidate.inStock) ||
    a.totalCents - b.totalCents ||
    Number(b.onSale) - Number(a.onSale) ||
    (rank.get(a.candidate.upc) ?? 0) - (rank.get(b.candidate.upc) ?? 0);
  const avoided = (o: Offer): number => Number(opts.avoid?.(o.candidate) ?? false);
  const order = (a: Offer, b: Offer): number =>
    (fits.size > 0 ? wrong(a) - wrong(b) : 0) ||
    avoided(a) - avoided(b) ||
    (organicFirst
      ? Number(b.candidate.inStock) - Number(a.candidate.inStock) ||
        Number(isOrganic(b.candidate)) - Number(isOrganic(a.candidate))
      : 0) || cheapest(a, b);

  const offers = pool.map((c) => offerFor(canonical, parts, c, opts.count)).sort(order);
  const chosen = chosenUpc ? candidates.find((c) => c.upc === chosenUpc) : undefined;
  const usualMissing = chosenUpc !== null && !chosen;
  if (offers.length === 0 && !chosen) return { pick: null, options: [], cheapestUpc: null, usualMissing };

  // Prefer no match over a wrong match: when no product has the food's words, nothing is picked for the family.
  // The unmatched products stay as options to look through; a product the family chose is still theirs.
  const guessed = fits.size === 0;
  let pick: Offer | null = guessed ? null : (offers[0] ?? null);
  let options = offers;
  if (chosen) {
    const existing = offers.find((o) => o.candidate.upc === chosen.upc);
    pick = existing ?? offerFor(canonical, parts, chosen, opts.count);
    if (!existing) {
      const kept = offers.slice(0, OPTIONS_LIMIT - 1);
      options = [...kept, pick].sort(order);
    }
  }
  options = options.slice(0, OPTIONS_LIMIT);
  if (pick === null) return { pick: null, options, cheapestUpc: null, usualMissing };
  return { pick, options, cheapestUpc: [...options].sort((a, b) => (fits.size > 0 ? wrong(a) - wrong(b) : 0) || cheapest(a, b))[0]?.candidate.upc ?? null, usualMissing };
}

/** The cheapest cents per gram, millilitre or item among the pooled candidates, by shelf price. */
export function perBase(
  canonical: string,
  kind: Quantity['kind'],
  candidates: Candidate[],
): { centsPerBase: number; candidate: Candidate } | null {
  let best: { centsPerBase: number; candidate: Candidate } | null = null;
  for (const c of poolOf(candidates)) {
    if (!c.relevant) continue; // a price from a product that is not the food would be a wrong price
    const cents = c.promoCents ?? c.regularCents;
    if (!(cents > 0)) continue;
    const size = c.soldBy === 'WEIGHT' ? POUND : c.size;
    if (!size) continue;
    const amount = convert(canonical, size.amount, size.kind, kind);
    if (!(amount > 0)) continue;
    const centsPerBase = cents / amount;
    if (!best || centsPerBase < best.centsPerBase) best = { centsPerBase, candidate: c };
  }
  return best;
}
