import type { Quantity } from '@/lib/domain/types';
import { isVague } from '@/lib/domain/units';

/**
 * Turning list rows into Instacart line items. Pure, and it carries only the food name and its amount:
 * no meal, person, diet, allergy, household or note ever goes in.
 * Units: https://docs.instacart.com/developer_platform_api/api/units_of_measurement
 */

/** One row to send: the food, the row's own amount words ("2 lb"), and its amount. */
export interface SendItem {
  canonical: string;
  text: string;
  qty: Quantity;
}

export interface InstacartLineItem {
  name: string;
  display_text: string;
  line_item_measurements: { quantity: number; unit: string }[];
}

/** Instacart's own cap on one list. */
const MAX_LINES = 100;

const G_PER_OZ = 28.349523125;
const G_PER_LB = 453.59237;
const ML_PER_TBSP = 14.78676478;
const ML_PER_CUP = 236.5882365;
const ML_PER_QUART = 946.352946;
const ML_PER_GALLON = 3785.411784;

type Measurement = InstacartLineItem['line_item_measurements'][number];

/** Up to the cent, after rounding to 3 decimals so float noise (2.0000000001) does not gain a cent. Never 0. */
const usQty = (x: number): number => Math.max(0.01, Math.ceil(Math.round(x * 1000) / 10) / 100);
/** Whole numbers, rounded up; never 0. */
const whole = (x: number): number => Math.max(1, Math.ceil(Math.round(x * 1000) / 1000));

const COUNT_UNIT: Record<string, string> = {
  can: 'can', bunch: 'bunch', head: 'head', package: 'package', pack: 'package', ear: 'ears', ears: 'ears',
};

function measurements(q: Quantity): Measurement[] {
  if (q.kind === 'mass') {
    const us = q.amount >= 227 ? { quantity: usQty(q.amount / G_PER_LB), unit: 'pound' } : { quantity: usQty(q.amount / G_PER_OZ), unit: 'ounce' };
    return [us, { quantity: whole(q.amount), unit: 'gram' }];
  }
  if (q.kind === 'volume') {
    const [per, unit] =
      q.amount >= 3785 ? [ML_PER_GALLON, 'gallon']
        : q.amount >= 946 ? [ML_PER_QUART, 'quart']
          : q.amount >= 60 ? [ML_PER_CUP, 'cup']
            : [ML_PER_TBSP, 'tablespoon'];
    return [{ quantity: usQty(q.amount / per), unit }, { quantity: whole(q.amount), unit: 'milliliter' }];
  }
  // A bare count, or "each", is N each. A count word Instacart has (can, bunch, head, package, ears) keeps its word.
  if (q.countUnit === undefined || q.countUnit === 'each') return [{ quantity: whole(q.amount), unit: 'each' }];
  if (Object.hasOwn(COUNT_UNIT, q.countUnit)) return [{ quantity: whole(q.amount), unit: COUNT_UNIT[q.countUnit] }];
  // Any other count word (clove, slice, sprig, leaf, jar) is part of a food, not whole items: one each, and the
  // amount stays in display_text for the family to read on Instacart.
  return [{ quantity: 1, unit: 'each' }];
}

function toLineItem(item: SendItem): InstacartLineItem {
  const name = item.canonical;
  if (isVague(item.qty)) {
    return { name, display_text: name, line_item_measurements: [{ quantity: 1, unit: 'each' }] };
  }
  const text = item.text.trim();
  return { name, display_text: text ? `${text} ${name}` : name, line_item_measurements: measurements(item.qty) };
}

/** At most 100 lines, in the list's order. */
export const toLineItems = (items: SendItem[]): InstacartLineItem[] => items.slice(0, MAX_LINES).map(toLineItem);
