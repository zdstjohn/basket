import { describe, expect, it } from 'vitest';
import { addAdded, listAdded, removeAdded } from '@/lib/db/queries/list';
import { ADDED, buildShoppingList } from '@/lib/domain/list';
import { addIdeas, readAdded } from '@/lib/list/added';
import { stub } from '../helpers/sb-stub';

describe('readAdded', () => {
  it.each([
    ['milk', { canonical: 'milk', amount: 1, unit: 'each', role: 'dairy' }],
    ['  Paper   Towels ', { canonical: 'paper towels', amount: 1, unit: 'each', role: 'other' }],
    ['2 milk', { canonical: 'milk', amount: 2, unit: 'each', role: 'dairy' }],
    ['1 gallon milk', { canonical: 'milk', amount: 1, unit: 'gallon', role: 'dairy' }],
    ['milk 1 gallon', { canonical: 'milk', amount: 1, unit: 'gallon', role: 'dairy' }],
    ['12oz cheddar', { canonical: 'cheddar', amount: 12, unit: 'oz', role: 'dairy' }],
    ['baby spinach 1 bag', { canonical: 'baby spinach', amount: 1, unit: 'bag', role: 'produce' }],
    ['2 boxes mac and cheese', { canonical: 'mac and cheese', amount: 2, unit: 'box' }],
    ['a loaf of bread', { canonical: 'bread', amount: 1, unit: 'loaf', role: 'bakery' }],
    ['2 loaves bread', { canonical: 'bread', amount: 2, unit: 'loaf' }],
    ['bag of ice', { canonical: 'ice', amount: 1, unit: 'bag', role: 'frozen' }],
    ['paper towels 6 rolls', { canonical: 'paper towels', amount: 6, unit: 'roll', role: 'other' }],
    ['eggs 1 dozen', { canonical: 'eggs', amount: 12, unit: 'each', role: 'dairy' }],
    ['a dozen eggs', { canonical: 'eggs', amount: 12, unit: 'each' }],
    ['box cutter', { canonical: 'box cutter', amount: 1, unit: 'each' }],
    ['trash bags', { canonical: 'trash bags', amount: 1, unit: 'each' }],
    ['cream of mushroom soup', { canonical: 'cream of mushroom soup', amount: 1, unit: 'each' }],
    ['7up', { canonical: '7up', amount: 1, unit: 'each', role: 'other' }],
    ['2% milk', { canonical: '2% milk', amount: 1, unit: 'each' }],
  ])('%s', (typed, want) => expect(readAdded(typed)).toMatchObject(want));
  it.each(['', '   ', '12', '!!'])('%j names nothing', (typed) => expect(readAdded(typed)).toBeNull());
});

describe('addIdeas', () => {
  it('offers names with a word that starts with what was typed', () => {
    expect(addIdeas('paper', [], new Set()).map((i) => i.canonical)).toEqual(['paper towels', 'paper plates', 'paper napkins', 'parchment paper', 'toilet paper', 'wrapping paper']);
    expect(addIdeas('foil', [], new Set()).map((i) => i.canonical)).toEqual(['aluminum foil']);
  });
  it('puts the household’s own foods first and leaves out what is on the list', () => {
    const got = addIdeas('pap', [{ canonical: 'papaya', role: 'produce' }], new Set(['paper towels'])).map((i) => i.canonical);
    expect(got).toEqual(['papaya', 'paper plates', 'paper napkins', 'parchment paper', 'toilet paper', 'wrapping paper']);
  });
  it('offers nothing before a word is typed', () => expect(addIdeas(' ', [], new Set())).toEqual([]));
});

describe('added things on the list', () => {
  const build = (o: Partial<Parameters<typeof buildShoppingList>[0]>) =>
    buildShoppingList({ scaled: [], staples: [], alwaysHave: [], haveIt: new Set(), outsideBudget: new Set(), storeFor: () => 'fred_meyer', estimateFor: () => null, ...o });
  const salt = { canonical: 'salt', amount: 1, unit: 'each', role: 'pantry' as const };
  it('says who put it there', () => expect(build({ added: [salt] })[0]).toMatchObject({ canonical: 'salt', sources: [ADDED], haveIt: false }));
  it('is bought even when it is an always-have', () =>
    expect(build({ added: [salt], alwaysHave: ['salt'] })[0]).toMatchObject({ haveIt: false, alwaysHave: false }));
  it('joins the row of the same food', () => {
    const rows = build({ added: [salt], staples: [salt] });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ sources: ['Staples', ADDED], qty: { amount: 2 } });
  });
});

describe('week_added', () => {
  const line = { canonical: 'milk', amount: 1, unit: 'each', role: 'dairy' as const };
  it('reads as empty where the table is not there yet, and throws any other error', async () => {
    expect(await listAdded(stub(() => ({ error: { code: 'PGRST205', message: 'no table' } })).sb, 'w')).toEqual([]);
    await expect(listAdded(stub(() => ({ error: { code: '42501', message: 'denied' } })).sb, 'w')).rejects.toThrow('denied');
  });
  it('adds once', async () => {
    const o = { householdId: 'h', weekId: 'w', line };
    const { sb, ops } = stub(() => ({ data: [{ id: 'a' }] }));
    expect(await addAdded(sb, o)).toBe('added');
    expect(ops[0].payload).toEqual({ household_id: 'h', week_id: 'w', ...line });
    expect(await addAdded(stub(() => ({ error: { code: '23505', message: 'dup' } })).sb, o)).toBe('there');
    await expect(addAdded(stub(() => ({ data: [] })).sb, o)).rejects.toThrow();
  });
  it('takes one off by name', async () => {
    const { sb, ops } = stub(() => ({ data: [] }));
    await removeAdded(sb, 'w', 'Milk');
    expect(ops[0].filters.filter(([f]) => f === 'eq').map(([, ...a]) => a)).toEqual([['week_id', 'w'], ['canonical', 'milk']]);
  });
});
