import { describe, expect, it } from 'vitest';
import { addSides, copySides, listSides, NightGoneError, quickSideMeal } from '@/lib/db/queries/sides';
import { andList, QUICK_SIDES, sidesFor, withSides } from '@/lib/domain/sides';
import { ovenHeat, tasksOf } from '@/lib/cook/together';
import { stub } from '../helpers/sb-stub';

const night = { id: 'n1', meal_id: 'main' };

describe('sidesFor and the words', () => {
  it('is that night’s sides, and never the dinner itself', () => {
    const sides = [
      { id: 'a', nightId: 'n1', mealId: 'rice' },
      { id: 'b', nightId: 'n2', mealId: 'salad' },
      { id: 'c', nightId: 'n1', mealId: 'main' },
    ];
    expect(sidesFor(sides, night).map((s) => s.id)).toEqual(['a']);
  });
  it('joins names, and keeps the capitals of an abbreviation', () => {
    expect(andList(['a', 'b', 'c'])).toBe('a, b and c');
    expect(withSides(['Garlic bread', 'BBQ beans'])).toBe('with garlic bread and BBQ beans');
    expect(withSides([])).toBe('');
  });
});

describe('quick sides', () => {
  it('each has steps the timeline can read, inside its own minutes', () => {
    for (const s of QUICK_SIDES) {
      const tasks = tasksOf({ id: s.key, name: s.name, steps: s.steps, totalMinutes: s.minutes }, 0);
      expect(tasks.length).toBeGreaterThan(1);
      expect(Math.abs(tasks.reduce((n, t) => n + t.hands + t.alone, 0) - s.minutes)).toBeLessThanOrEqual(2);
    }
    const bread = QUICK_SIDES[0];
    expect(ovenHeat({ id: 'x', name: 'x', steps: bread.steps, totalMinutes: 15 })).toBe(375);
  });

  it('is found again rather than saved twice', async () => {
    const { sb, ops } = stub(() => ({ data: { id: 'held' } }));
    expect(await quickSideMeal(sb, 'h', QUICK_SIDES[0])).toBe('held');
    expect(ops).toHaveLength(1);
    expect(ops[0].filters).toEqual(expect.arrayContaining([['eq', 'household_id', 'h'], ['eq', 'side_key', 'garlic-bread']]));
  });
});

describe('the queries', () => {
  it('lists a week’s sides', async () => {
    const { sb } = stub(() => ({ data: [{ id: 's', week_meal_id: 'n1', meal_id: 'rice', week_meals: { week_id: 'w' } }] }));
    expect(await listSides(sb, 'w')).toEqual([{ id: 's', nightId: 'n1', mealId: 'rice' }]);
    await expect(listSides(stub(() => ({ error: { message: 'boom' } })).sb, 'w')).rejects.toThrow('boom');
  });

  it('adds each once, and says so when the dinner is gone', async () => {
    const { sb, ops } = stub();
    await addSides(sb, 'h', 'n1', ['rice', 'rice', 'salad']);
    expect(ops.map((o) => o.payload)).toEqual([
      { household_id: 'h', week_meal_id: 'n1', meal_id: 'rice' },
      { household_id: 'h', week_meal_id: 'n1', meal_id: 'salad' },
    ]);
    await expect(addSides(stub(() => ({ error: { message: 'fk', code: '23503' } })).sb, 'h', 'n1', ['rice'])).rejects.toBeInstanceOf(NightGoneError);
  });

  it('copies only the nights that were copied', async () => {
    const { sb, ops } = stub((op) =>
      op.verb === 'select'
        ? { data: [{ household_id: 'h', week_meal_id: 'old1', meal_id: 'rice' }, { household_id: 'h', week_meal_id: 'old2', meal_id: 'salad' }] }
        : undefined,
    );
    await copySides(sb, 'w', new Map([['old1', 'new1']]));
    expect(ops[1]).toMatchObject({ verb: 'insert', payload: [{ household_id: 'h', week_meal_id: 'new1', meal_id: 'rice' }] });
  });
});
