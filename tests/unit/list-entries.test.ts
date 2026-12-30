import { describe, expect, it } from 'vitest';
import { toMeal } from '@/lib/db/queries/meals';
import { tacosRow, wm } from './leftover-fixtures';
import type { WeekMeal } from '@/lib/db/rows';
import { plannedDays, weekEntries } from '@/lib/list/entries';

const meals = new Map([[tacosRow.id, tacosRow]]);

describe('weekEntries', () => {
  it('a leftovers night is not an entry', () => {
    const rows = [wm('a', 'wed', tacosRow.id, { servings_override: 7.6 }), wm('b', 'fri', tacosRow.id, { servings_override: 0, leftover_of: 'a' })];
    expect(weekEntries(rows, meals)).toEqual([{ meal: toMeal(tacosRow), servings: 7.6 }]);
  });
  it('keeps ordinary nights, with and without an override, and drops a night whose meal did not load', () => {
    const rows = [wm('a', 'mon', tacosRow.id), wm('c', 'tue', 'gone')];
    expect(weekEntries(rows, meals)).toEqual([{ meal: toMeal(tacosRow), servings: null }]);
  });
  it('a leftovers night whose cooking night is not in the rows still buys nothing', () => {
    expect(weekEntries([wm('b', 'fri', tacosRow.id, { servings_override: 0, leftover_of: 'a' })], meals)).toEqual([]);
  });
  it('a row cached before this release has no leftover_of and still buys', () => {
    const old = { ...wm('a', 'mon', tacosRow.id) } as Partial<WeekMeal>;
    delete old.leftover_of;
    expect(weekEntries([old as WeekMeal], meals)).toHaveLength(1);
  });
  it('a night’s sides are bought at the usual amount, though its dinner is doubled, and a leftovers night has none', () => {
    const rice = { ...tacosRow, id: 'rice', name: 'Rice' };
    const all = new Map([...meals, ['rice', rice]]);
    const rows = [wm('a', 'wed', tacosRow.id, { servings_override: 7.6 }), wm('b', 'fri', tacosRow.id, { servings_override: 0, leftover_of: 'a' })];
    const sides = [{ id: 's1', nightId: 'a', mealId: 'rice' }, { id: 's2', nightId: 'b', mealId: 'rice' }];
    expect(weekEntries(rows, all, undefined, sides)).toEqual([
      { meal: toMeal(tacosRow), servings: 7.6 },
      { meal: toMeal(rice), servings: null },
    ]);
  });
  describe('slots', () => {
    const rows = [wm('a', 'mon', tacosRow.id), wm('b', 'tue', tacosRow.id, { slot: 'breakfast' })];
    it('only slots that are on are bought', () => {
      expect(weekEntries(rows, meals, ['dinner'])).toHaveLength(1);
      expect(weekEntries(rows, meals, ['dinner', 'breakfast'])).toHaveLength(2);
    });
    it('with no slots given it behaves as before', () => {
      expect(weekEntries(rows, meals)).toHaveLength(2);
    });
    it('a leftovers row is dropped whatever the slots', () => {
      const withLeft = [...rows, wm('c', 'fri', tacosRow.id, { servings_override: 0, leftover_of: 'a' })];
      expect(weekEntries(withLeft, meals, ['dinner', 'breakfast'])).toHaveLength(2);
      expect(weekEntries(withLeft, meals)).toHaveLength(2);
    });
    it('a row in a slot that is off cannot make a leftovers row buy', () => {
      const off = [wm('a', 'mon', tacosRow.id, { slot: 'breakfast' }), wm('c', 'fri', tacosRow.id, { servings_override: 0, leftover_of: 'a' })];
      expect(weekEntries(off, meals, ['dinner'])).toEqual([]);
    });
    it('plannedDays lists the days with a cooked row in the slot', () => {
      expect(plannedDays(rows, 'breakfast')).toEqual(['tue']);
      expect(plannedDays(rows, 'dinner')).toEqual(['mon']);
      expect(plannedDays(rows, 'lunch')).toEqual([]);
    });
  });
});
