import type { ScaledLine } from './scaling';
import type { IngredientLine, Quantity, Role } from './types';
import { addQuantities, isVague, quantityOrCount, SIZE_WORDS } from './units';

/** Safeway is shopped through an Instacart link; it is a store only while Instacart is set up. */
export type Store = 'fred_meyer' | 'amazon' | 'costco' | 'safeway';

export interface ListItem {
  /** The food name (`canonical`): one row per food, and the key of its have-it / got-it flags. */
  key: string;
  canonical: string;
  /** The first part that is not vague, else the first part. */
  qty: Quantity;
  /** Everything the week needs of this food: plain counts, named counts, mass, volume, then vague notes. */
  parts: Quantity[];
  role: Role;
  store: Store;
  estimateCents: number | null;
  haveIt: boolean;
  alwaysHave: boolean;
  outsideBudget: boolean;
  sources: string[];
  /** The use-it-up foods that cover this row this week (Task 2's coveringFoods); absent when none. */
  usingUp?: string[];
}

/** The source of a thing the household typed onto the list. */
export const ADDED = 'Added by you';

const STORES: Store[] = ['fred_meyer', 'amazon', 'costco', 'safeway'];
const ROLES: Role[] = [
  'meat', 'fish', 'veg_protein', 'produce', 'dairy', 'bakery', 'frozen', 'pantry', 'other',
];

/** One spelling per food: trimmed, lower case, spaces collapsed, NFC. Plurals stay apart (the name is the item's key). */
export const normFood = (s: string): string => s.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
const norm = normFood;

/** Same-kind amounts add up under one of these. */
const kindKey = (q: Quantity): string =>
  q.kind === 'count' ? `count:${q.countUnit ?? ''}` : q.kind;

/** Plain counts, named counts (by name), mass, volume; vague notes last. */
function partRank(q: Quantity): number {
  if (isVague(q)) return 4;
  if (q.kind === 'count') return q.countUnit ? 1 : 0;
  return q.kind === 'mass' ? 2 : 3;
}

const comparePart = (a: Quantity, b: Quantity): number =>
  partRank(a) - partRank(b) || cmp(a.countUnit ?? '', b.countUnit ?? '');

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** "Salt and pepper" on one recipe line. */
const SALT_AND_PEPPER = /^((?:(?:kosher|sea|table|fine|coarse)\s+)*salt)\s*(?:and|&)\s*(?:(?:freshly|ground|cracked|black)\s+)*pepper$/;
const TO_TASTE: Quantity = { amount: 1, kind: 'count', base: 'each', countUnit: 'to taste' };

/** Water from the tap: the cook measures it, nobody buys it. */
const TAP_WATER = /^(?:(?:warm|hot|cold|cool|lukewarm|boiling|ice|iced|tap|filtered|tepid)\s+)*water$/;

/** A dinner's line as things to buy: no tap water, salt and pepper are two foods, and "1 large" onion is one onion. */
function toBuy(line: ScaledLine): ScaledLine[] {
  if (TAP_WATER.test(norm(line.canonical))) return [];
  const both = SALT_AND_PEPPER.exec(norm(line.canonical));
  // One shared amount can't be split between them, and either jar holds far more than a dinner needs.
  if (both) return [{ ...line, canonical: both[1], qty: TO_TASTE }, { ...line, canonical: 'black pepper', qty: TO_TASTE }];
  const { countUnit, ...plain } = line.qty;
  return [countUnit !== undefined && SIZE_WORDS.has(countUnit) ? { ...line, qty: plain } : line];
}

export function buildShoppingList(input: {
  scaled: ScaledLine[];
  staples: IngredientLine[];
  /** Things typed onto this week's list: always to buy, even an always-have. */
  added?: IngredientLine[];
  alwaysHave: string[];
  haveIt: Set<string>;
  outsideBudget: Set<string>;
  storeFor(canonical: string, role: Role): Store;
  estimateFor(canonical: string, qty: Quantity, store: Store): number | null;
  /** The total you typed for this much of the food (not a guess), or null. */
  userCents?(canonical: string, qty: Quantity, store: Store): number | null;
}): ListItem[] {
  const lines: ScaledLine[] = [
    ...input.scaled.flatMap(toBuy),
    ...input.staples.map((s) => ({
      canonical: s.canonical,
      qty: quantityOrCount(s.amount, s.unit),
      role: s.role,
      sources: ['Staples'],
    })),
    ...(input.added ?? []).map((s) => ({
      canonical: s.canonical,
      qty: quantityOrCount(s.amount, s.unit),
      role: s.role,
      sources: [ADDED],
    })),
  ];

  const merged = new Map<
    string,
    { canonical: string; parts: Map<string, Quantity>; role: Role; sources: string[] }
  >();
  for (const line of lines) {
    const canonical = norm(line.canonical);
    const existing = merged.get(canonical);
    if (!existing) {
      merged.set(canonical, {
        canonical,
        parts: new Map([[kindKey(line.qty), line.qty]]),
        role: line.role,
        sources: [...new Set(line.sources)],
      });
      continue;
    }
    const k = kindKey(line.qty);
    const have = existing.parts.get(k);
    // Same kind key guarantees compatible quantities.
    existing.parts.set(k, have ? (addQuantities(have, line.qty) ?? have) : line.qty);
    for (const s of line.sources) if (!existing.sources.includes(s)) existing.sources.push(s);
  }

  const always = new Set(input.alwaysHave.map(norm));
  const items: ListItem[] = [];
  for (const [key, m] of merged) {
    const parts = [...m.parts.values()]
      .map((p): Quantity => (p.kind === 'count' ? { ...p, amount: Math.ceil(p.amount - 1e-9) + 0 } : p))
      .sort(comparePart);
    const qty = parts.find((p) => !isVague(p)) ?? parts[0];
    const store = input.storeFor(m.canonical, m.role);
    const isAlways = always.has(m.canonical) && !m.sources.includes(ADDED);
    // A price you typed is the total for the whole row; otherwise add up the parts that have a price.
    let estimateCents = input.userCents?.(m.canonical, qty, store) ?? null;
    if (estimateCents === null) {
      for (const p of parts) {
        const c = input.estimateFor(m.canonical, p, store);
        if (c !== null) estimateCents = (estimateCents ?? 0) + c;
      }
    }
    items.push({
      key,
      canonical: m.canonical,
      qty,
      parts,
      role: m.role,
      store,
      estimateCents,
      haveIt: isAlways || input.haveIt.has(key),
      alwaysHave: isAlways,
      outsideBudget: input.outsideBudget.has(key),
      sources: m.sources,
    });
  }

  return items.sort(
    (a, b) =>
      STORES.indexOf(a.store) - STORES.indexOf(b.store) ||
      ROLES.indexOf(a.role) - ROLES.indexOf(b.role) ||
      cmp(a.canonical, b.canonical) ||
      cmp(a.key, b.key),
  );
}

export function listTotals(items: ListItem[]): {
  totalCents: number;
  byStore: Record<Store, { cents: number; count: number }>;
  missingEstimates: number;
} {
  const byStore: Record<Store, { cents: number; count: number }> = {
    fred_meyer: { cents: 0, count: 0 },
    amazon: { cents: 0, count: 0 },
    costco: { cents: 0, count: 0 },
    safeway: { cents: 0, count: 0 },
  };
  let totalCents = 0;
  let missingEstimates = 0;
  for (const it of items) {
    if (it.haveIt) continue;
    byStore[it.store].count += 1;
    byStore[it.store].cents += it.estimateCents ?? 0;
    // Outside the budget it is outside the total too, so its price is not missing from it.
    if (it.estimateCents === null && !it.outsideBudget) missingEstimates += 1;
    if (!it.outsideBudget) totalCents += it.estimateCents ?? 0;
  }
  return { totalCents, byStore, missingEstimates };
}
