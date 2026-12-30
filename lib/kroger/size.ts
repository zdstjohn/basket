import { toQuantity } from '@/lib/domain/units';
import type { Quantity } from '@/lib/domain/types';

// "16 oz", "1.5 lb", "1/2 gal", "12 ct", "2 x 15 oz": an optional pack count, an amount, a unit.
const AMOUNT = String.raw`\d+\s+\d+/\d+|\d+/\d+|\d+(?:\.\d+)?|\.\d+`;
const SIZE = new RegExp(String.raw`^(?:(\d+(?:\.\d+)?)\s*x\s*)?(${AMOUNT})\s*([a-z][a-z ]*?)\.?$`, 'i');
// "6 ct / 16.9 fl oz": a pack count, then the size of each.
const PACK = new RegExp(String.raw`^(\d+(?:\.\d+)?)\s*(?:ct|count|pk|pack)\s*/\s*(.+)$`, 'i');
// "4 sticks / 16 oz", "8 slices / 7 oz": pieces of one package, and the weight of all of it.
const PIECES = /^\d+(?:\.\d+)?\s*(?:sticks?|slices?|pieces?|links?|patties)\s*\/\s*(.+)$/i;
const COUNT_UNITS = new Set(['ct', 'count', 'each', 'ea']);
// Kroger's short forms that the shared unit table doesn't know.
const ALIASES: Record<string, string> = { gal: 'gallon', qt: 'quart', pt: 'pint', ltr: 'liter', onz: 'oz', fo: 'fl oz', floz: 'fl oz' };
// A trailing container word ("5 lb bag") says nothing about the size.
const CONTAINER = /\s+(?:bag|box|bottle|carton|jar|can|pouch|tub|container|pkg|package|tray)s?$/i;

function amountOf(text: string): number {
  const mixed = /^(\d+)\s+(\d+)\/(\d+)$/.exec(text);
  if (mixed) return Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
  const frac = /^(\d+)\/(\d+)$/.exec(text);
  if (frac) return Number(frac[1]) / Number(frac[2]);
  return Number(text);
}

/**
 * A Kroger package size as a quantity (grams, millilitres or items); null when it can't be read.
 * `eachGrams` is what one of the food weighs, when known: "8 ct / 12 oz" of buns is 12 oz in all, while
 * "3 ct / 1 lb" of beef is a pound each, and only the food's own weight tells the two apart.
 */
export function parseSize(size: string, eachGrams: number | null = null): Quantity | null {
  const text = size.trim().toLowerCase().replace(/^net\s*wt\.?\s*/, '').replace(/\s*\([^)]*\)\s*$/, '');
  if (text === 'each' || text === 'ea') return { amount: 1, kind: 'count', base: 'each' };
  const pieces = PIECES.exec(text);
  if (pieces) return parseSize(pieces[1]);
  const pack = PACK.exec(text);
  if (pack) {
    const inner = parseSize(pack[2]);
    const n = Number(pack[1]);
    if (!inner || inner.kind === 'count' || !(n > 0)) return null;
    const off = (grams: number): number => Math.abs(Math.log(grams / (eachGrams as number)));
    const inAll = eachGrams !== null && inner.kind === 'mass' && off(inner.amount / n) < off(inner.amount);
    return inAll ? inner : { ...inner, amount: inner.amount * n };
  }
  const m = SIZE.exec(text.replace(CONTAINER, ''));
  if (!m) return null;
  const packs = m[1] === undefined ? 1 : Number(m[1]);
  const amount = packs * amountOf(m[2]);
  if (!(amount > 0) || !Number.isFinite(amount)) return null;
  const unit = m[3].trim();
  return toQuantity(amount, COUNT_UNITS.has(unit) ? 'each' : (ALIASES[unit] ?? unit));
}
