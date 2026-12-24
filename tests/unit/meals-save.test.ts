import { describe, expect, it } from 'vitest';
import { draftFromOption } from '@/lib/ai/recipes';
import { familyOfFive } from '@/lib/fixtures/household';
import { fakeSpoonacular } from '@/lib/recipes/search/fake';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db/types';
import { AllergySwapError, saveMeal } from '@/lib/db/queries/meals';
import type { PersonChange } from '@/lib/domain/types';

// A chainable stand-in for the Supabase query builder (as in household-queries.test.ts).
function mockClient(peopleRows: unknown[] = []) {
  const inserted: unknown[] = [];
  let table = '';
  const builder: unknown = new Proxy(
    {},
    {
      get(_t, prop) {
        if (prop === 'then') return (resolve: (v: unknown) => unknown) => resolve({ data: table === 'people' ? peopleRows : { id: 'm1' }, error: null });
        return (...args: unknown[]) => {
          if (prop === 'insert') inserted.push(args[0]);
          return builder;
        };
      },
    },
  );
  const sb = { from: (t: string) => { table = t; return builder; } } as unknown as SupabaseClient<Database>;
  return { sb, inserted };
}

const draft = {
  name: 'White bean and mushroom soup',
  baseServings: 4,
  ingredients: [{ canonical: 'cremini mushrooms', amount: 8, unit: 'oz', role: 'produce' as const }],
  vegSwap: null,
  sourceUrl: 'https://example.com/soup',
  photo: { url: 'https://example.com/soup.jpg', credit: 'Example', creditUrl: 'https://example.com/soup' },
};
const leaveOut: PersonChange = { personId: 'daughter-4', food: 'mushrooms', action: 'leave_out' };

const today = {
  household_id: 'h',
  name: draft.name,
  base_servings: 4,
  ingredients: draft.ingredients,
  veg_swap: null,
  everyone_vegetarian: false,
  is_favorite: true,
  source_url: 'https://example.com/soup',
  photo_url: 'https://example.com/soup.jpg',
  photo_credit: 'Example',
  photo_credit_url: 'https://example.com/soup',
  steps: null,
  total_minutes: null,
  method: null,
  make_ahead: false,
  rating: null,
  rating_count: null,
  likes: null,
  facts_checked_at: null,
  prep: [],
};

describe('saveMeal needs an ingredient', () => {
  it('refuses a meal with no ingredients (a typed-by-hand draft before its first line) and writes nothing', async () => {
    const { sb, inserted } = mockClient();
    await expect(saveMeal(sb, 'h', { ...draft, ingredients: [], isFavorite: true })).rejects.toThrow('at least one ingredient');
    expect(inserted).toEqual([]);
  });
});

describe('saveMeal and person_changes', () => {
  it('saves the choices made on the draft with the meal', async () => {
    const { sb, inserted } = mockClient();
    await saveMeal(sb, 'h', { ...draft, personChanges: [leaveOut], isFavorite: true });
    expect(inserted).toEqual([{ ...today, person_changes: [leaveOut] }]);
  });
  it('saves an empty list when the draft has no choices', async () => {
    const { sb, inserted } = mockClient();
    await saveMeal(sb, 'h', { ...draft, isFavorite: true });
    expect(inserted).toEqual([{ ...today, person_changes: [] }]);
  });
  it('drops a change that names that person’s allergy, and keeps the others', async () => {
    const { sb, inserted } = mockClient([
      { id: 'daughter-4', allergies: ['tree nuts'] },
      { id: 'son', allergies: [] },
    ]);
    const nuts: PersonChange = { personId: 'daughter-4', food: 'almonds', action: 'leave_out' };
    const sonOut: PersonChange = { personId: 'son', food: 'mushrooms', action: 'leave_out' };
    await saveMeal(sb, 'h', { ...draft, personChanges: [nuts, sonOut, leaveOut], isFavorite: true });
    expect((inserted[0] as { person_changes: unknown }).person_changes).toEqual([sonOut, leaveOut]);
  });
});

describe('saveMeal refuses a swap-in food that is anyone’s allergy', () => {
  const walnuts = { canonical: 'walnuts', amountPerServing: 0.25, unit: 'cup', role: 'pantry' as const };
  const zucchini = { canonical: 'zucchini', amountPerServing: 0.25, unit: 'each', role: 'produce' as const };
  const household = [{ id: 'daughter-4', allergies: [] }, { id: 'son', allergies: ['tree nuts'] }];
  it('throws a clear error and writes nothing', async () => {
    const { sb, inserted } = mockClient(household);
    const swap: PersonChange = { personId: 'daughter-4', food: 'mushrooms', action: 'swap', swap: walnuts };
    await expect(saveMeal(sb, 'h', { ...draft, personChanges: [swap], isFavorite: true })).rejects.toBeInstanceOf(AllergySwapError);
    expect(inserted).toEqual([]);
  });
  it('saves a swap nobody is allergic to', async () => {
    const { sb, inserted } = mockClient(household);
    const swap: PersonChange = { personId: 'daughter-4', food: 'mushrooms', action: 'swap', swap: zucchini };
    await saveMeal(sb, 'h', { ...draft, personChanges: [swap], isFavorite: true });
    expect((inserted[0] as { person_changes: unknown }).person_changes).toEqual([swap]);
  });
});

describe('saveMeal and the meal facts', () => {
  it('writes the cleaned facts and when they were checked', async () => {
    const { sb, inserted } = mockClient();
    const before = Date.now();
    await saveMeal(sb, 'h', {
      ...draft, isFavorite: true,
      steps: ['<b>Simmer</b> the beans.', 'Serve.'], totalMinutes: 40, method: 'stovetop', rating: 9.2, ratingCount: 812.5, likes: null,
    });
    const row = inserted[0] as Record<string, unknown>;
    expect(row).toMatchObject({
      steps: ['Simmer the beans.', 'Serve.'], total_minutes: 40, method: 'stovetop', make_ahead: false,
      rating: null, rating_count: 812, likes: null,
    });
    expect(typeof row.facts_checked_at).toBe('string');
    expect(Date.parse(row.facts_checked_at as string)).toBeGreaterThanOrEqual(before - 1000);
  });

  it('leaves facts_checked_at empty with neither steps nor minutes', async () => {
    const { sb, inserted } = mockClient();
    await saveMeal(sb, 'h', { ...draft, isFavorite: true, rating: 4.5, ratingCount: 10 });
    const row = inserted[0] as Record<string, unknown>;
    expect(row.facts_checked_at ?? null).toBeNull();
    expect(row).toMatchObject({ rating: 4.5, rating_count: 10, steps: null, total_minutes: null });
  });

  it('a method that is not one of ours is dropped, so the table check never trips', async () => {
    const { sb, inserted } = mockClient();
    await saveMeal(sb, 'h', { ...draft, isFavorite: true, method: 'microwave' as never, totalMinutes: 4320 });
    expect(inserted[0]).toMatchObject({ method: null, total_minutes: null, facts_checked_at: null });
  });
});

describe('a meal saved from a Spoonacular option', () => {
  it('stores no steps, minutes or likes (its terms allow only id, title and image); method from the title alone', async () => {
    process.env.AI_FAKE = '1';
    const [spoon] = await fakeSpoonacular('tacos');
    const option = {
      ...spoon, title: 'Slow cooker chicken tacos', totalMinutes: 35, likes: 340,
      steps: ['Bake the chicken at 400°F.', 'Warm the tortillas.'],
    };
    const d = await draftFromOption(option, familyOfFive);
    expect(d).toMatchObject({ steps: null, totalMinutes: null, likes: null, rating: null, ratingCount: null, method: 'slow_cooker' });
    const { sb, inserted } = mockClient();
    await saveMeal(sb, 'h', { ...d, isFavorite: true });
    expect(inserted[0]).toMatchObject({
      steps: null, total_minutes: null, likes: null, rating: null, rating_count: null, method: 'slow_cooker', facts_checked_at: null,
    });
    const plain = await draftFromOption({ ...option, title: 'Chicken tacos' }, familyOfFive);
    expect(plain.method).toBeNull(); // the steps say "Bake", but they are not ours to read
  });

  it('a big-site option keeps its facts', async () => {
    process.env.AI_FAKE = '1';
    const [spoon] = await fakeSpoonacular('tacos');
    const d = await draftFromOption({ ...spoon, source: 'sites', totalMinutes: 35, steps: ['Bake at 400°F.'] }, familyOfFive);
    expect(d).toMatchObject({ steps: ['Bake at 400°F.'], totalMinutes: 35, method: 'oven' });
  });
});

describe('saveMeal keeps what to do ahead with the meal', () => {
  it('saves an empty list for the tacos fixture, and never says it was set by hand', async () => {
    process.env.AI_FAKE = '1';
    const [spoon] = await fakeSpoonacular('tacos');
    const d = await draftFromOption({ ...spoon, source: 'sites', totalMinutes: 35, steps: ['Bake at 400°F.'] }, familyOfFive);
    const { sb, inserted } = mockClient();
    await saveMeal(sb, 'h', { ...d, isFavorite: true });
    expect(inserted[0]).toMatchObject({ prep: [] });
    expect(inserted[0]).not.toHaveProperty('prep_by_hand');
  });

  it('saves one slow cooker item for a draft named Slow cooker chili', async () => {
    const { sb, inserted } = mockClient();
    await saveMeal(sb, 'h', { ...draft, name: 'Slow cooker chili', isFavorite: true });
    const row = inserted[0] as { prep: { id: string; kind: string; when: string; hours: number }[] };
    expect(row.prep).toEqual([{ id: 'slow', kind: 'slow_cooker', text: 'Start the slow cooker', when: 'hours_before', hours: 8, on: true }]);
    expect(row).not.toHaveProperty('prep_by_hand');
  });
});

describe('saveMeal with a recipe card', () => {
  it('keeps the photos, who it is from and the note', async () => {
    const { sb, inserted } = mockClient();
    await saveMeal(sb, 'h', { ...draft, isFavorite: true, card: { paths: ['h/card-1-1.jpg'], from: ' Grandma ', note: '' } });
    expect(inserted[0]).toMatchObject({ card_paths: ['h/card-1-1.jpg'], recipe_from: 'Grandma', card_note: null });
  });

  it('writes none of the card columns for any other meal', async () => {
    const { sb, inserted } = mockClient();
    await saveMeal(sb, 'h', { ...draft, isFavorite: true });
    expect(Object.keys(inserted[0] as object)).not.toEqual(expect.arrayContaining(['card_paths']));
  });
});
