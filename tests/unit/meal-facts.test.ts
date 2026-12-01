import { describe, expect, it } from 'vitest';
import { setMealFacts, toFacts } from '@/lib/db/queries/meals';
import type { MealRow } from '@/lib/db/rows';
import { alsoSaved, changedFacts } from '@/lib/domain/method';
import { siteName } from '@/lib/recipes/sites';
import type { MealFacts } from '@/lib/domain/types';

const none: MealFacts = {
  steps: null, totalMinutes: null, method: null, makeAhead: false, rating: null, ratingCount: null, likes: null,
};
const seven = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
const rated = { rating: 4.7, ratingCount: 812 };

describe('alsoSaved', () => {
  it('steps and popularity', () => {
    expect(alsoSaved({ ...none, steps: seven, ...rated }, 'Budget Bytes')).toBe(
      '7 steps and ★ 4.7 from 812 ratings, from Budget Bytes. Only your household sees the steps.',
    );
  });
  it('steps only', () => {
    expect(alsoSaved({ ...none, steps: seven }, 'Budget Bytes')).toBe('7 steps, from Budget Bytes. Only your household sees the steps.');
  });
  it('popularity only', () => {
    expect(alsoSaved({ ...none, ...rated }, 'Budget Bytes')).toBe('★ 4.7 from 812 ratings, from Budget Bytes.');
  });
  it('likes only, when there is no rating', () => {
    expect(alsoSaved({ ...none, likes: 2340 }, 'Spoonacular')).toBe('♥ 2,340 likes, from Spoonacular.');
  });
  it('no source leaves out ", from …"', () => {
    expect(alsoSaved({ ...none, steps: seven, ...rated }, null)).toBe(
      '7 steps and ★ 4.7 from 812 ratings. Only your household sees the steps.',
    );
    expect(alsoSaved({ ...none, likes: 2340 }, null)).toBe('♥ 2,340 likes.');
  });
  it('neither is null; time, method and make-ahead are not part of it', () => {
    expect(alsoSaved(none, 'Budget Bytes')).toBeNull();
    expect(alsoSaved({ ...none, totalMinutes: 30, method: 'oven', makeAhead: true, steps: [], likes: 0 }, 'Budget Bytes')).toBeNull();
  });
  it('one step is singular', () => {
    expect(alsoSaved({ ...none, steps: ['Warm it.'] }, 'Budget Bytes')).toBe('1 step, from Budget Bytes. Only your household sees the steps.');
  });
});

const row = (cols: Partial<MealRow>): MealRow =>
  ({
    id: 'm1', household_id: 'h1', name: 'Soup', base_servings: 4, ingredients: [], veg_swap: null,
    steps: null, total_minutes: null, method: null, make_ahead: false, rating: null, rating_count: null, likes: null,
    ...cols,
  }) as unknown as MealRow;

describe('toFacts', () => {
  it('reads null columns as nulls and makeAhead false', () => {
    expect(toFacts(row({}))).toEqual(none);
    expect(toFacts(row({ make_ahead: null as unknown as boolean }))).toEqual(none);
  });
  it('reads saved columns back, a numeric rating as a number', () => {
    expect(
      toFacts(row({
        steps: ['Warm it.'], total_minutes: 30, method: 'stovetop', make_ahead: true,
        rating: '4.7' as unknown as number, rating_count: 1203, likes: null,
      })),
    ).toEqual({ ...none, steps: ['Warm it.'], totalMinutes: 30, method: 'stovetop', makeAhead: true, rating: 4.7, ratingCount: 1203 });
  });
  it('drops a method it does not know', () => {
    expect(toFacts(row({ method: 'microwave' })).method).toBeNull();
  });
});

describe('setMealFacts', () => {
  const fakeSb = () => {
    const patches: unknown[] = [];
    const sb = {
      from: () => ({
        update: (patch: unknown) => {
          patches.push(patch);
          return { eq: () => ({ select: () => ({ single: async () => ({ data: row({}), error: null }) }) }) };
        },
      }),
    };
    return { sb: sb as never, patches };
  };

  it('writes the time, method and make-ahead, minutes through cleanMinutes', async () => {
    const { sb, patches } = fakeSb();
    await setMealFacts(sb, 'm1', { totalMinutes: 45.4, method: 'slow_cooker', makeAhead: true });
    await setMealFacts(sb, 'm1', { totalMinutes: 0, method: null, makeAhead: false });
    await setMealFacts(sb, 'm1', { totalMinutes: 5000, method: 'microwave' as never, makeAhead: false });
    expect(patches).toEqual([
      { total_minutes: 45, method: 'slow_cooker', make_ahead: true },
      { total_minutes: null, method: null, make_ahead: false },
      { total_minutes: null, method: null, make_ahead: false },
    ]);
  });
  it('touches nothing else (steps, rating and the check time stay)', async () => {
    const { sb, patches } = fakeSb();
    await setMealFacts(sb, 'm1', { totalMinutes: 30, method: 'oven', makeAhead: false });
    expect(Object.keys(patches[0] as object).sort()).toEqual(['make_ahead', 'method', 'total_minutes']);
  });
  it('writes only the fields it is given: a backfilled method stays when only the minutes are saved', async () => {
    const { sb, patches } = fakeSb();
    await setMealFacts(sb, 'm1', { totalMinutes: 25 });
    await setMealFacts(sb, 'm1', { method: 'grill' });
    await setMealFacts(sb, 'm1', { makeAhead: true, totalMinutes: 0 });
    expect(patches).toEqual([{ total_minutes: 25 }, { method: 'grill' }, { total_minutes: null, make_ahead: true }]);
  });
  it('writes nothing when nothing changed', async () => {
    const { sb, patches } = fakeSb();
    expect(await setMealFacts(sb, 'm1', {})).toBeNull();
    expect(patches).toEqual([]);
  });
  it('fails loudly when the update fails', async () => {
    const sb = {
      from: () => ({ update: () => ({ eq: () => ({ select: () => ({ single: async () => ({ data: null, error: { message: 'no' } }) }) }) }) }),
    };
    await expect(setMealFacts(sb as never, 'm1', { totalMinutes: 30, method: null, makeAhead: false })).rejects.toThrow('no');
  });
});

describe('siteName', () => {
  it('names a known site, a subdomain of one too', () => {
    expect(siteName('https://www.budgetbytes.com/fake-taco-bowls')).toBe('Budget Bytes');
    expect(siteName('https://recipes.allrecipes.com/x')).toBe('Allrecipes');
  });
  it('falls back to the host, without www', () => {
    expect(siteName('https://www.example.com/soup')).toBe('example.com');
    expect(siteName('https://cooking.example.org/soup')).toBe('cooking.example.org');
  });
  it('is null for a bad link or none', () => {
    expect(siteName('not a url')).toBeNull();
    expect(siteName('')).toBeNull();
    expect(siteName(null)).toBeNull();
  });
});

describe('changedFacts', () => {
  // The sheet opened before the backfill wrote a method: what it opened with is all it knows.
  const opened: MealFacts = { ...none };
  it('only the minutes when only the minutes were changed', () => {
    expect(changedFacts(opened, { totalMinutes: 25, method: null, makeAhead: false })).toEqual({ totalMinutes: 25 });
  });
  it('each field that differs from what the sheet opened with, a cleared one too', () => {
    const was: MealFacts = { ...none, totalMinutes: 40, method: 'oven', makeAhead: true };
    expect(changedFacts(was, { totalMinutes: 40, method: null, makeAhead: false })).toEqual({ method: null, makeAhead: false });
    expect(changedFacts(was, { totalMinutes: null, method: 'oven', makeAhead: true })).toEqual({ totalMinutes: null });
  });
  it('nothing when nothing changed', () => {
    expect(changedFacts(opened, { totalMinutes: null, method: null, makeAhead: false })).toEqual({});
  });
});
