import { describe, expect, it } from 'vitest';
import { PersonChangeSchema } from '@/lib/ai/schemas';
import { AllergySwapError, setPersonChanges, toMeal } from '@/lib/db/queries/meals';
import type { MealRow } from '@/lib/db/rows';
import { isAllergyChange } from '@/lib/domain/flags';
import type { PersonChange } from '@/lib/domain/types';
import { familyOfFive } from '@/lib/fixtures/household';
import { soup } from '@/lib/fixtures/soup';

const row = (person_changes: unknown): MealRow =>
  ({
    id: 'm1', household_id: 'h1', name: 'Soup', base_servings: 4, ingredients: soup.ingredients, veg_swap: null,
    everyone_vegetarian: false, is_favorite: false, created_at: '', photo_credit: null, photo_credit_url: null,
    photo_path: null, photo_url: null, source_url: null, times_planned: 0, person_changes,
  }) as unknown as MealRow;

const good: PersonChange = { personId: 'son', food: 'mushrooms', action: 'leave_out' };
const zucchini = { canonical: 'zucchini', amountPerServing: 0.25, unit: 'each', role: 'produce' as const };

describe('PersonChangeSchema', () => {
  it('needs a swap when the action is swap, and takes a leave out without one', () => {
    expect(PersonChangeSchema.safeParse(good).success).toBe(true);
    expect(PersonChangeSchema.safeParse({ ...good, action: 'swap' }).success).toBe(false);
    expect(PersonChangeSchema.safeParse({ ...good, action: 'swap', swap: zucchini }).success).toBe(true);
    expect(PersonChangeSchema.safeParse({ ...good, food: '' }).success).toBe(false);
  });
});

describe('toMeal and person_changes', () => {
  it('drops the entries that fail and keeps the good one', () => {
    const bad = [{ personId: 5 }, 'junk', { personId: 'x', food: 'y', action: 'swap' }];
    expect(toMeal(row([good, ...bad])).personChanges).toEqual([good]);
  });
  it('reads a missing or odd column as no changes', () => {
    expect(toMeal(row(null)).personChanges).toEqual([]);
    expect(toMeal(row({ not: 'a list' })).personChanges).toEqual([]);
  });
});

describe('an allergy is never left out or swapped', () => {
  const nutty = familyOfFive.map((p) => (p.id === 'son' ? { ...p, allergies: ['tree nuts'] } : p));
  const son = nutty[2];
  it('knows a change that names one of the person’s allergies, by family', () => {
    expect(isAllergyChange({ personId: 'son', food: 'almonds', action: 'leave_out' }, son)).toBe(true);
    expect(isAllergyChange({ personId: 'son', food: 'tree nuts', action: 'swap', swap: zucchini }, son)).toBe(true);
    expect(isAllergyChange({ personId: 'son', food: 'mushrooms', action: 'leave_out' }, son)).toBe(false);
    expect(isAllergyChange({ personId: 'son', food: 'almonds', action: 'leave_out' }, familyOfFive[2])).toBe(false);
  });

  // `saved` is the meal's person_changes as stored; `written` gets what an update sends.
  const fakeSb = (people: unknown[], saved: PersonChange[] = []) => {
    const calls: string[] = [];
    const written: unknown[] = [];
    const sb = {
      from: (table: string) => {
        calls.push(table);
        if (table === 'people') return { select: async () => ({ data: people, error: null }) };
        return {
          select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { person_changes: saved }, error: null }) }) }),
          update: (patch: unknown) => {
            calls.push('meals.update');
            written.push(patch);
            return { eq: () => ({ select: () => ({ single: async () => ({ data: row([]), error: null }) }) }) };
          },
        };
      },
    };
    return { sb: sb as never, calls, written };
  };

  it('setPersonChanges rejects a change for an allergy and writes nothing', async () => {
    const { sb, calls } = fakeSb([{ id: 'son', allergies: ['tree nuts'] }]);
    await expect(setPersonChanges(sb, 'm1', [{ personId: 'son', food: 'almonds', action: 'leave_out' }])).rejects.toThrow(/allergy/i);
    expect(calls).not.toContain('meals.update');
  });
  it('setPersonChanges saves a won’t-eat change', async () => {
    const { sb, calls } = fakeSb([{ id: 'son', allergies: ['tree nuts'] }]);
    await setPersonChanges(sb, 'm1', [good]);
    expect(calls).toContain('meals.update');
  });

  const walnuts = { canonical: 'walnuts', amountPerServing: 0.25, unit: 'cup', role: 'pantry' as const };
  const swapIn = (swap: typeof zucchini | typeof walnuts): PersonChange => ({ personId: 'daughter-4', food: 'mushrooms', action: 'swap', swap });

  it('setPersonChanges refuses a swap-in food that is anyone’s allergy, by family, and writes nothing', async () => {
    // Daughter (4) won't eat mushrooms; walnuts would go on the one shared list, and Son is allergic to tree nuts.
    const { sb, calls } = fakeSb([{ id: 'daughter-4', allergies: [] }, { id: 'son', allergies: ['tree nuts'] }]);
    const err = await setPersonChanges(sb, 'm1', [swapIn(walnuts)]).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AllergySwapError);
    expect((err as Error).message).toBe('Walnuts matches an allergy in your household, so it can’t be swapped in. Pick something else, and check every label.');
    expect(calls).not.toContain('meals.update');
  });
  it('setPersonChanges saves a swap-in food nobody is allergic to', async () => {
    const { sb, calls } = fakeSb([{ id: 'daughter-4', allergies: [] }, { id: 'son', allergies: ['tree nuts'] }]);
    await setPersonChanges(sb, 'm1', [swapIn(zucchini)]);
    expect(calls).toContain('meals.update');
  });

  // Walnuts were swapped in for Daughter (4) (who won't eat mushrooms) before Son's tree-nut allergy was added.
  const household = [
    { id: 'son', name: 'Son', age: 8, allergies: ['tree nuts'], dislikes: [] },
    { id: 'daughter-6', name: 'Daughter', age: 6, allergies: [], dislikes: [] },
    { id: 'daughter-4', name: 'Daughter', age: 4, allergies: [], dislikes: ['mushrooms'] },
  ];
  it('only the changes that differ from the saved ones are checked: an unrelated leave-out names the swap already there', async () => {
    const { sb, calls } = fakeSb(household, [swapIn(walnuts)]);
    const sonOut: PersonChange = { personId: 'son', food: 'onions', action: 'leave_out' };
    const err = await setPersonChanges(sb, 'm1', [swapIn(walnuts), sonOut]).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AllergySwapError);
    expect((err as Error).message).toBe('Walnuts is already swapped in for Daughter (4) and now matches an allergy. Change that first.');
    expect(calls).not.toContain('meals.update');
  });
  it('changing that swap to a food nobody is allergic to goes through', async () => {
    const { sb, written } = fakeSb(household, [swapIn(walnuts)]);
    await setPersonChanges(sb, 'm1', [swapIn(zucchini)]);
    expect(written).toEqual([{ person_changes: [swapIn(zucchini)] }]);
  });
  it('taking that swap away goes through', async () => {
    const { sb, written } = fakeSb(household, [swapIn(walnuts)]);
    await setPersonChanges(sb, 'm1', []);
    expect(written).toEqual([{ person_changes: [] }]);
  });
  it('a stale saved swap whose person was deleted is dropped, so it never blocks another change', async () => {
    const sonOut: PersonChange = { personId: 'son', food: 'onions', action: 'leave_out' };
    const gone = household.filter((p) => p.id !== 'daughter-4');
    const { sb, written } = fakeSb(gone, [swapIn(walnuts)]);
    await setPersonChanges(sb, 'm1', [swapIn(walnuts), sonOut]);
    expect(written).toEqual([{ person_changes: [sonOut] }]);
  });
  it('a stale saved swap whose person no longer flags that food is dropped, so it never blocks another change', async () => {
    const sonOut: PersonChange = { personId: 'son', food: 'onions', action: 'leave_out' };
    const over = household.map((p) => (p.id === 'daughter-4' ? { ...p, dislikes: ['olives'] } : p));
    const { sb, written } = fakeSb(over, [swapIn(walnuts)]);
    await setPersonChanges(sb, 'm1', [swapIn(walnuts), sonOut]);
    expect(written).toEqual([{ person_changes: [sonOut] }]);
  });
  it('a person who still flags the food by its family keeps the refusal: the swap is named, to be changed first', async () => {
    const byMember = household.map((p) => (p.id === 'daughter-4' ? { ...p, dislikes: ['cremini'] } : p));
    const { sb, calls } = fakeSb(byMember, [swapIn(walnuts)]);
    const err = await setPersonChanges(sb, 'm1', [swapIn(walnuts)]).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AllergySwapError);
    expect(calls).not.toContain('meals.update');
  });

  it('a saved change on a food that has since become that person’s allergy is dropped, not a reason to refuse', async () => {
    // Son had almonds left out; tree nuts became his allergy later. An allergy is never left out, and no won't-eat box
    // is shown for an allergy to take it back, so it is dropped when the next change saves.
    const almondsOut: PersonChange = { personId: 'son', food: 'almonds', action: 'leave_out' };
    const { sb, written } = fakeSb(household, [almondsOut]);
    await setPersonChanges(sb, 'm1', [almondsOut, good]);
    expect(written).toEqual([{ person_changes: [good] }]);
  });
});
