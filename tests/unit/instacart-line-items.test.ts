import { describe, expect, it } from 'vitest';
import type { Quantity } from '@/lib/domain/types';
import { toLineItems, type SendItem } from '@/lib/instacart/line-items';

// https://docs.instacart.com/developer_platform_api/api/units_of_measurement (the units Basket uses)
const DOCUMENTED = new Set([
  'cup', 'gallon', 'milliliter', 'quart', 'tablespoon',
  'gram', 'ounce', 'pound',
  'bunch', 'can', 'each', 'ears', 'head', 'package',
]);

const mass = (g: number): Quantity => ({ amount: g, kind: 'mass', base: 'g' });
const vol = (ml: number): Quantity => ({ amount: ml, kind: 'volume', base: 'ml' });
const count = (n: number, countUnit?: string): Quantity =>
  countUnit === undefined ? { amount: n, kind: 'count', base: 'each' } : { amount: n, kind: 'count', base: 'each', countUnit };
const one = (qty: Quantity, canonical = 'food', text = 'x') => toLineItems([{ canonical, text, qty }])[0];
const m = (qty: Quantity) => one(qty).line_item_measurements;

describe('toLineItems', () => {
  it('2 lb stays exactly 2 lb (no cent from float noise), grams round up', () => {
    expect(toLineItems([{ canonical: 'chicken thighs', text: '2 lb', qty: mass(907.18474) }])).toEqual([
      { name: 'chicken thighs', display_text: '2 lb chicken thighs',
        line_item_measurements: [{ quantity: 2, unit: 'pound' }, { quantity: 908, unit: 'gram' }] }]);
  });

  it('mass: pound from 227 g, else ounce', () => {
    expect(m(mass(907.2))[0]).toEqual({ quantity: 2, unit: 'pound' });
    expect(m(mass(100))).toEqual([{ quantity: 3.53, unit: 'ounce' }, { quantity: 100, unit: 'gram' }]);
    expect(m(mass(227))[0].unit).toBe('pound');
    expect(m(mass(226))[0].unit).toBe('ounce');
  });

  it('volume: gallon, quart, cup, tablespoon, then milliliter', () => {
    expect(m(vol(78))).toEqual([{ quantity: 0.33, unit: 'cup' }, { quantity: 78, unit: 'milliliter' }]);
    expect(m(vol(20))).toEqual([{ quantity: 1.36, unit: 'tablespoon' }, { quantity: 20, unit: 'milliliter' }]);
    expect(m(vol(3800))).toEqual([{ quantity: 1.01, unit: 'gallon' }, { quantity: 3800, unit: 'milliliter' }]);
    expect(m(vol(1000))[0]).toEqual({ quantity: 1.06, unit: 'quart' });
  });

  it('counts round up to whole numbers in Instacart count words', () => {
    expect(m(count(7))).toEqual([{ quantity: 7, unit: 'each' }]);
    expect(m(count(1.5, 'bunch'))).toEqual([{ quantity: 2, unit: 'bunch' }]);
    expect(m(count(2, 'pack'))).toEqual([{ quantity: 2, unit: 'package' }]);
    expect(m(count(4, 'ear'))).toEqual([{ quantity: 4, unit: 'ears' }]);
    expect(m(count(4, 'ears'))).toEqual([{ quantity: 4, unit: 'ears' }]);
    expect(m(count(1, 'can'))[0].unit).toBe('can');
    expect(m(count(1, 'head'))[0].unit).toBe('head');
    expect(m(count(1, 'package'))[0].unit).toBe('package');
    expect(m(count(3, 'each'))).toEqual([{ quantity: 3, unit: 'each' }]);
  });

  it.each([
    ['cloves', 'clove', 3, '3 cloves'],
    ['slices', 'slice', 8, '8 slices'],
    ['sprigs', 'sprig', 4, '4 sprigs'],
    ['leaves', 'leaf', 6, '6 leaves'],
    ['a jar', 'jar', 2, '2 jars'],
  ])('count word %s is sent as 1 each, with the amount kept in display_text', (_label, unit, n, words) => {
    expect(one(count(n, unit), 'garlic', words)).toEqual({
      name: 'garlic', display_text: `${words} garlic`, line_item_measurements: [{ quantity: 1, unit: 'each' }] });
  });

  it('a plain count (no count word) stays N each', () => {
    expect(one(count(7), 'eggs', '7')).toEqual({ name: 'eggs', display_text: '7 eggs', line_item_measurements: [{ quantity: 7, unit: 'each' }] });
  });

  it('a vague note sends one of the food, named alone', () => {
    expect(one(count(1, 'to taste'), 'black pepper', 'to taste')).toEqual({
      name: 'black pepper', display_text: 'black pepper', line_item_measurements: [{ quantity: 1, unit: 'each' }] });
  });

  it('sends only name, display_text and measurements', () => {
    const item = { canonical: 'milk', text: '1 gal', qty: vol(3785.411784), note: 'allergy: nuts', household: 'h1' } as SendItem;
    expect(Object.keys(one(item.qty, item.canonical, item.text)).sort()).toEqual(['display_text', 'line_item_measurements', 'name']);
    expect(JSON.stringify(toLineItems([item]))).not.toMatch(/allergy|h1/);
  });

  it('150 items → 100 lines; every quantity > 0; every unit documented', () => {
    const qtys = [mass(0.4), mass(5000), vol(0.2), vol(9000), count(0.01), count(0.3, 'can'), count(2, 'pinch')];
    const items: SendItem[] = Array.from({ length: 150 }, (_, i) => ({ canonical: `food ${i}`, text: 'some', qty: qtys[i % qtys.length] }));
    const lines = toLineItems(items);
    expect(lines).toHaveLength(100);
    for (const l of lines) for (const x of l.line_item_measurements) {
      expect(x.quantity).toBeGreaterThan(0);
      expect(DOCUMENTED.has(x.unit)).toBe(true);
    }
  });
});
