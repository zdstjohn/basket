import { describe, expect, it } from 'vitest';
import { familyOfFive } from '@/lib/fixtures/household';
import { eachGramsKnown } from '@/lib/domain/density';
import { packagesNeeded } from '@/lib/domain/packages';
import { parseSize } from '@/lib/kroger/size';
import type { Role } from '@/lib/domain/types';
import type { Day } from '@/lib/domain/weeks';
import type { ScaledLine } from '@/lib/domain/scaling';
import {
  activeDays, basicLines, cleanPicks, ownPick, planBasic, weekBasics, weekIndex,
  type Basic, type OwnUnit, type Pick, type PickFood, type PickKind,
} from '@/lib/domain/basics';
import { BREAKFASTS, LUNCH_MAINS, LUNCH_SIDES, LUNCH_SNACKS } from '@/lib/domain/basic-picks';

const sunWeek: Day[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const school: Day[] = ['mon', 'tue', 'wed', 'thu', 'fri'];
const food = (canonical: string, amount = 1, unit = 'each', role: Role = 'produce'): PickFood => ({ canonical, amount, unit, role });
const p = (key: string, kind: PickKind, foods: PickFood[]): Pick => ({ key, name: key, kind, foods });
const box = (picks: Pick[], days = school): Basic => ({ id: 'b', slot: 'lunch', personId: 'son', days, picks });
const total = (lines: ScaledLine[], c: string) => lines.filter((l) => l.canonical === c).reduce((n, l) => n + l.qty.amount, 0);

describe('basics', () => {
it('takes turns through the mains: three and two over five days', () => {
  const b = box([p('sandwich', 'main', [food('bread', 2, 'slice', 'bakery')]), p('quesadilla', 'main', [food('tortillas', 1, 'each', 'bakery')])]);
  const plan = planBasic(b, school);
  expect(plan.map((d) => d.picks[0].key)).toEqual(['sandwich', 'quesadilla', 'sandwich', 'quesadilla', 'sandwich']);
  const lines = basicLines(b, plan, familyOfFive, 'Son’s lunchbox');
  expect(total(lines, 'bread')).toBe(6);
  expect(total(lines, 'tortillas')).toBe(2);
  expect(lines.every((l) => l.sources[0] === 'Son’s lunchbox')).toBe(true);
});
it('packs two sides a day from three, and all of them when there are two or fewer', () => {
  const sides = ['apple', 'carrots', 'yogurt'].map((k) => p(k, 'side', [food(k)]));
  const three = planBasic(box([p('m', 'main', []), ...sides]), ['mon', 'tue', 'wed']);
  expect(three.map((d) => d.picks.filter((x) => x.kind === 'side').map((x) => x.key))).toEqual([['apple', 'carrots'], ['yogurt', 'apple'], ['carrots', 'yogurt']]);
  expect(planBasic(box([p('m', 'main', []), sides[0]]), ['mon', 'tue']).map((d) => d.picks.filter((x) => x.kind === 'side').length)).toEqual([1, 1]);
});
it('a lunchbox with no main, and a basic with no picks, plan nothing', () => {
  expect(planBasic(box([p('apple', 'side', [food('apple')])]), school)).toEqual([]);
  expect(planBasic(box([]), school)).toEqual([]);
});
it('a main that buys nothing still fills the day', () => {
  const b = box([p('leftovers', 'main', []), p('apple', 'side', [food('apple')])]);
  expect(total(basicLines(b, planBasic(b, school), familyOfFive, 's'), 'apple')).toBe(5);
});
it('skips days off for lunchboxes only, and follows the week’s own order', () => {
  expect(activeDays(box([]), sunWeek, { daysOff: ['thu', 'fri'], replaced: [] })).toEqual(['mon', 'tue', 'wed']);
  const breakfast: Basic = { id: 'x', slot: 'breakfast', personId: null, days: school, picks: [] };
  expect(activeDays(breakfast, sunWeek, { daysOff: ['thu', 'fri'], replaced: ['tue'] })).toEqual(['mon', 'wed', 'thu', 'fri']);
  expect(activeDays(box([], ['tue', 'thu']), ['wed', 'thu', 'fri', 'sat', 'sun', 'mon', 'tue'], { daysOff: [], replaced: [] })).toEqual(['thu', 'tue']);
});
it('scales breakfast by everyone’s portions and leaves a vegetarian out of the meat', () => {
  const b: Basic = { id: 'x', slot: 'breakfast', personId: null, days: ['mon'], picks: [p('eggs', 'main', [food('eggs', 2, 'each', 'dairy'), food('bacon', 2, 'slice', 'meat')])] };
  const lines = basicLines(b, planBasic(b, ['mon']), familyOfFive, 'Breakfasts');
  expect(total(lines, 'eggs')).toBeCloseTo(7.6, 5);
  expect(total(lines, 'bacon')).toBeCloseTo(5.6, 5);
  expect(basicLines(b, planBasic(b, ['mon']), [familyOfFive[1]], 'Breakfasts').some((l) => l.canonical === 'bacon')).toBe(false);
});
it('puts the week together and drops a lunchbox whose child is gone', () => {
  const breakfast: Basic = { id: 'x', slot: 'breakfast', personId: null, days: school, picks: [p('cereal', 'main', [food('cereal', 1, 'cup', 'pantry')])] };
  const son = box([p('sandwich', 'main', [food('bread', 2, 'slice', 'bakery')])]);
  const gone: Basic = { ...son, id: 'g', personId: 'nobody' };
  const got = weekBasics([breakfast, son, gone], familyOfFive, sunWeek, { daysOff: ['fri'], breakfastPlanned: ['mon'], weekStart: '2026-12-07' }, (b) => b.slot);
  expect(got.planned.map((x) => [x.basic.id, x.days.length])).toEqual([['x', 4], ['b', 4]]);
  expect(total(got.lines, 'bread')).toBe(8);
  expect(total(got.lines, 'cereal')).toBeCloseTo(4 * 236.588 * 3.8, 0);   // cups are ml in a Quantity
});
it('carries the rotation across weeks, so seven mains on five school days all get a turn', () => {
  const mains = Array.from({ length: 7 }, (_, i) => p('m' + i, 'main', [food('food' + i)]));
  const b = box(mains);
  const weeks = ['2026-11-30', '2026-12-07', '2026-12-14'];
  expect(weekIndex('2026-12-07')).toBe(weekIndex('2026-11-30') + 1);
  const seen = (n: number) => new Set(weeks.slice(0, n).flatMap((w) => weekBasics([b], familyOfFive, school, { daysOff: [], breakfastPlanned: [], weekStart: w }, () => 's').planned[0].plan.map((d) => d.picks[0].key)));
  expect(seen(1).size).toBe(5);
  expect(seen(2).size).toBe(7);
  expect(seen(3).size).toBe(7);
  // Deterministic, and a week's own days still run in order from where the last week left off.
  const wk = (w: string) => weekBasics([b], familyOfFive, school, { daysOff: [], breakfastPlanned: [], weekStart: w }, () => 's').planned[0].plan.map((d) => d.picks[0].key);
  expect(wk('2026-11-30')).toEqual(wk('2026-11-30'));
  expect(wk('2026-12-07')[0]).toBe('m' + ((weekIndex('2026-12-07') * 5) % 7));
});
it('rotates only through the days that are on, and a day off does not use up a turn', () => {
  const mains = ['a', 'b', 'c', 'd', 'e'].map((k) => p(k, 'main', [food(k)]));
  const b = box(mains);
  const got = weekBasics([b], familyOfFive, school, { daysOff: ['tue', 'thu'], breakfastPlanned: [], weekStart: '2026-12-07' }, () => 's').planned[0];
  expect(got.days).toEqual(['mon', 'wed', 'fri']);
  const start = (weekIndex('2026-12-07') * 5) % 5;
  expect(got.plan.map((d) => d.picks[0].key)).toEqual([0, 1, 2].map((n) => mains[(start + n) % 5].key));
  expect(got.plan.map((d) => d.day)).toEqual(['mon', 'wed', 'fri']);
});
it('skips an adult’s lunchbox, and the children’s still rotate', () => {
  const mains = [p('x', 'main', [food('x')]), p('y', 'main', [food('y')])];
  const adult: Basic = { ...box(mains), id: 'a', personId: 'dad' };
  const kid: Basic = { ...box(mains), id: 'k', personId: 'son' };
  const got = weekBasics([adult, kid], familyOfFive, school, { daysOff: [], breakfastPlanned: [], weekStart: '2026-12-07' }, () => 's');
  expect(got.planned.map((x) => x.basic.id)).toEqual(['k']);
  expect(got.lines.length).toBeGreaterThan(0);
});
it('cleans what the database hands back, entry by entry', () => {
  const good = { key: 'own:snack:seaweed snacks', name: 'Seaweed snacks', kind: 'snack', foods: [{ canonical: 'seaweed snacks', amount: 1, unit: 'pack', role: 'pantry' }] };
  expect(cleanPicks([good, { key: 'x' }, 'junk', { ...good, key: 'bad', foods: [{ canonical: 'x', amount: 0, unit: 'each', role: 'pantry' }] }, { ...good, name: 'again' }])).toEqual([good]);
  expect(cleanPicks(Array.from({ length: 500 }, (_, i) => ({ ...good, key: 'k' + i })))).toHaveLength(24);
  expect(cleanPicks({})).toEqual([]);
  expect(cleanPicks([{ ...good, name: 'x'.repeat(20000) }])[0].name).toHaveLength(60);
  expect(cleanPicks([{ ...good, foods: [{ ...good.foods[0], canonical: 'thinly sliced' }] }])).toEqual([]);
  expect(cleanPicks([{ ...good, foods: [{ ...good.foods[0], canonical: 'Apples, cut into wedges' }] }])[0].foods[0].canonical).toBe('apples');
});
it('makes a pick from something typed, in a unit the package maths handles', () => {
  expect(ownPick('snack', '  Seaweed Snacks ', 1, 'each')).toEqual({ pick: { key: 'own:snack:seaweed snacks', name: 'Seaweed Snacks', kind: 'snack', foods: [{ canonical: 'seaweed snacks', amount: 1, unit: 'each', role: 'other' }] } });
  expect(ownPick('main', 'Sausage', 1, 'each')).toMatchObject({ pick: { foods: [{ role: 'meat' }] } });
  expect(ownPick('main', 'Sausage', 1, 'each', 'veg_protein')).toMatchObject({ pick: { foods: [{ role: 'veg_protein' }] } });
  expect(ownPick('snack', 'Seaweed snacks', 1, 'pack' as OwnUnit)).toMatchObject({ pick: { foods: [{ unit: 'each' }] } });
  expect(ownPick('main', ' ', 1, 'each')).toEqual({ error: 'Give it a name.' });
  expect(ownPick('main', 'finely chopped', 1, 'each')).toEqual({ error: 'Give it a name.' });
  expect(ownPick('main', 'x'.repeat(61), 1, 'each')).toEqual({ error: 'Keep the name under 60 letters.' });
  expect(ownPick('main', 'Soup', 0, 'cup')).toEqual({ error: 'Enter an amount above zero.' });
  expect(ownPick('main', 'Soup', 1001, 'cup')).toEqual({ error: 'Enter an amount above zero.' });
});
it('ships built-in picks that are well formed, unique and already clean', () => {
  for (const list of [BREAKFASTS, LUNCH_MAINS, LUNCH_SIDES, LUNCH_SNACKS]) expect(cleanPicks(list)).toEqual(list);
  const all = [...BREAKFASTS, ...LUNCH_MAINS, ...LUNCH_SIDES, ...LUNCH_SNACKS];
  expect(new Set(all.map((x) => x.key)).size).toBe(all.length);
  expect(BREAKFASTS.every((x) => x.kind === 'main')).toBe(true);
  expect(LUNCH_MAINS.find((x) => x.name === 'Dinner leftovers')?.foods).toEqual([]);
});
it('writes every built-in food in a unit the package maths can buy', () => {
  const foods = [...BREAKFASTS, ...LUNCH_MAINS, ...LUNCH_SIDES, ...LUNCH_SNACKS].flatMap((x) => x.foods);
  expect(foods.filter((f) => /^slices?$/.test(f.unit))).toEqual([]);
  expect(foods.filter((f) => f.unit === 'each' && eachGramsKnown(f.canonical) === null)).toEqual([]);
  const BY_VOLUME_OK = ['rolled oats', 'blueberries', 'milk', 'maple syrup', 'peanut butter'];
  expect(foods.filter((f) => ['cup', 'tbsp'].includes(f.unit) && !BY_VOLUME_OK.includes(f.canonical))).toEqual([]);
});
});

// M1: the built-in amounts buy real packages. One week, the family of five, typical shelf sizes.
describe('built-in picks buy real packages', () => {
  const school5: Day[] = ['mon', 'tue', 'wed', 'thu', 'fri'];
  const find = (list: readonly Pick[], key: string): Pick => list.find((x) => x.key === key)!;
  const buy = (lines: ScaledLine[], canonical: string, size: string): number =>
    packagesNeeded(canonical, lines.filter((l) => l.canonical === canonical).map((l) => l.qty), parseSize(size));
  const breakfastWeek = (key: string) => {
    const b: Basic = { id: 'x', slot: 'breakfast', personId: null, days: school5, picks: [find(BREAKFASTS, key)] };
    return basicLines(b, planBasic(b, school5), familyOfFive, 'Breakfasts');
  };
  const lunchWeek = (picks: Pick[]) => {
    const b = box(picks);
    return basicLines(b, planBasic(b, school5), familyOfFive, 'Lunchbox');
  };

  it('breakfast bread, bacon, cereal and eggs', () => {
    const eggs = breakfastWeek('b:eggs');
    expect(buy(eggs, 'sandwich bread', '20 oz')).toBe(2);   // 5 days x 2 oz x 3.8 = 38 oz
    expect(buy(eggs, 'bacon', '12 oz')).toBe(2);            // 5 x 1.5 oz x 2.8 meat eaters = 21 oz
    expect(buy(eggs, 'eggs', '12 ct')).toBe(4);             // 5 x 2 x 3.8 = 38 eggs
    expect(buy(breakfastWeek('b:cereal'), 'cereal', '18 oz')).toBe(2); // 5 x 1.5 x 3.8 = 28.5 oz
  });
  it('each foods land on weight-sized packages', () => {
    expect(buy(breakfastWeek('b:bagels'), 'bagels', '20 oz')).toBe(4);       // 19 bagels x 100 g = 67 oz
    expect(buy(breakfastWeek('b:waffles'), 'frozen waffles', '12 oz')).toBe(4); // 38 x 35 g = 47 oz
  });
  it('a lunchbox week buys whole packages of yogurt, string cheese, granola bars and tortillas', () => {
    const lines = lunchWeek([
      find(LUNCH_MAINS, 'm:quesadilla'),
      find(LUNCH_SIDES, 's:yogurt'), find(LUNCH_SIDES, 's:cheese-stick'),
      find(LUNCH_SNACKS, 'k:granola-bar'),
    ]);
    expect(buy(lines, 'yogurt', '4 oz')).toBe(5);           // five 4 oz cups
    expect(buy(lines, 'string cheese', '12 oz')).toBe(1);   // 5 x 28 g = 5 oz
    expect(buy(lines, 'granola bars', '8.9 oz')).toBe(1);   // 5 x 24 g = 4.2 oz
    expect(buy(lines, 'flour tortillas', '16 oz')).toBe(1); // 5 x 45 g = 7.9 oz
  });
  it('bread for a week of turkey sandwiches', () => {
    expect(buy(lunchWeek([find(LUNCH_MAINS, 'm:turkey-sandwich')]), 'sandwich bread', '20 oz')).toBe(1); // 10 oz
  });
});
