import { describe, expect, it } from 'vitest';
import { familyOfFive } from '@/lib/fixtures/household';
import { packagesNeeded } from '@/lib/domain/packages';
import { parseSize } from '@/lib/kroger/size';
import { daysOfWeek } from '@/lib/domain/weeks';
import { weekBasics, type Basic, type Pick } from '@/lib/domain/basics';
import { BREAKFASTS, LUNCH_MAINS, LUNCH_SIDES, LUNCH_SNACKS } from '@/lib/domain/basic-picks';
import { sourceName } from '@/lib/week/basics-copy';
import { buildList, type ListInputs } from '@/lib/useWeekList';

// The week's list from the usual picks, the way the hook builds it, then whole packages of a shelf size.
const school = ['mon', 'tue', 'wed', 'thu', 'fri'] as const;
const find = (list: readonly Pick[], key: string): Pick => list.find((p) => p.key === key)!;
const leftovers = find(LUNCH_MAINS, 'm:leftovers');
const kids = ['son', 'daughter-6', 'daughter-4'];

function listFor(basics: Basic[]) {
  const { lines } = weekBasics(basics, familyOfFive, daysOfWeek('mon'), { daysOff: [], breakfastPlanned: [], weekStart: '2026-11-30' }, (b, p) => sourceName(b, p, familyOfFive));
  const raw: ListInputs = {
    entries: [], people: familyOfFive, staples: [], alwaysHave: [], itemState: {}, itemStores: [], categoryStore: {}, prices: [], extra: lines,
  };
  return buildList(raw).items;
}
/** Three children each pack this pick every school day: 15 uses. A side or snack rides on a main that buys nothing. */
const lunchWeek = (pick: Pick) =>
  listFor(kids.map((id) => ({ id, slot: 'lunch' as const, personId: id, days: [...school], picks: pick.kind === 'main' ? [pick] : [leftovers, pick] })));
/** The family of five eats this breakfast every school day. */
const breakfastWeek = (pick: Pick) => listFor([{ id: 'b', slot: 'breakfast', personId: null, days: [...school], picks: [pick] }]);
const buy = (items: ReturnType<typeof listFor>, food: string, size: string): number => {
  const row = items.find((i) => i.canonical === food)!;
  expect(row, food).toBeDefined();
  return packagesNeeded(row.canonical, row.parts, parseSize(size));
};

describe('a week of the usual picks buys real packages', () => {
  it('turkey sandwich: bread 15 x 2 oz = 30 oz is two 20 oz loaves; turkey 30 oz is four 9 oz packs', () => {
    const w = lunchWeek(find(LUNCH_MAINS, 'm:turkey-sandwich'));
    expect(buy(w, 'sandwich bread', '20 oz')).toBe(2);
    expect(buy(w, 'sliced turkey', '9 oz')).toBe(4);
  });
  it('cereal: 1.5 oz x 3.8 x 5 = 28.5 oz is three 12 oz boxes', () => {
    expect(buy(breakfastWeek(find(BREAKFASTS, 'b:cereal')), 'cereal', '12 oz')).toBe(3);
  });
  it('eggs, toast and bacon: bacon 1.5 x 2.8 x 5 = 21 oz is two 16 oz; eggs 2 x 3.8 x 5 = 38 are four 12 ct or three 18 ct', () => {
    const w = breakfastWeek(find(BREAKFASTS, 'b:eggs'));
    expect(buy(w, 'bacon', '16 oz')).toBe(2);
    expect(buy(w, 'eggs', '12 ct')).toBe(4);
    expect(buy(w, 'eggs', '18 ct')).toBe(3);
  });
  it('granola bars: 15 bars are three 6 ct boxes, or two 8.9 oz boxes (15 x 24 g = 12.7 oz)', () => {
    const w = lunchWeek(find(LUNCH_SNACKS, 'k:granola-bar'));
    expect(buy(w, 'granola bars', '6 ct')).toBe(3);
    expect(buy(w, 'granola bars', '8.9 oz')).toBe(2);
  });
  it('string cheese: 15 sticks are two 12 ct bags, or two 12 oz bags (15 x 28 g = 14.8 oz)', () => {
    const w = lunchWeek(find(LUNCH_SIDES, 's:cheese-stick'));
    expect(buy(w, 'string cheese', '12 ct')).toBe(2);
    expect(buy(w, 'string cheese', '12 oz')).toBe(2);
  });
  it('flour tortillas: 15 are two 10 ct packs, or two 17.5 oz packs (15 x 45 g = 23.8 oz)', () => {
    const w = lunchWeek(find(LUNCH_MAINS, 'm:quesadilla'));
    expect(buy(w, 'flour tortillas', '10 ct')).toBe(2);
    expect(buy(w, 'flour tortillas', '17.5 oz')).toBe(2);
  });
  it('yogurt side: 15 x 4 oz = 60 oz is two 32 oz tubs', () => {
    expect(buy(lunchWeek(find(LUNCH_SIDES, 's:yogurt')), 'yogurt', '32 oz')).toBe(2);
  });
  it('popcorn: 15 x 0.5 oz = 7.5 oz is two 4.4 oz bags', () => {
    expect(buy(lunchWeek(find(LUNCH_SNACKS, 'k:popcorn')), 'popcorn', '4.4 oz')).toBe(2);
  });
  it('apples: 15 apples are two 3 lb bags', () => {
    expect(buy(lunchWeek(find(LUNCH_SIDES, 's:apple')), 'apples', '3 lb')).toBe(2);
  });
  it('trail mix: 15 x 1 oz = 15 oz is one 26 oz bag', () => {
    expect(buy(lunchWeek(find(LUNCH_SNACKS, 'k:trail-mix')), 'trail mix', '26 oz')).toBe(1);
  });
  it('rolled oats: 0.5 cup x 3.8 x 5 = 9.5 cups is one 42 oz canister', () => {
    expect(buy(breakfastWeek(find(BREAKFASTS, 'b:oatmeal')), 'rolled oats', '42 oz')).toBe(1);
  });
});
