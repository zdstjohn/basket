import { describe, expect, it } from 'vitest';
import { flagsOf } from '@/components/flags/FlagLines';
import { draftFlags } from '@/components/add-meal/RecipePage';
import type { RecipeDraft } from '@/lib/ai/schemas';
import { mealFlags } from '@/lib/domain/flags';
import type { Meal, Person, PersonChange } from '@/lib/domain/types';
import { familyOfFive } from '@/lib/fixtures/household';
import { soup } from '@/lib/fixtures/soup';

// Daughter (4) won't eat mushrooms and has zucchini swapped in for her. Son won't eat zucchini; Dad is allergic to it.
const people: Person[] = familyOfFive.map((p) =>
  p.id === 'daughter-4' ? { ...p, dislikes: ['mushrooms'] }
    : p.id === 'son' ? { ...p, dislikes: ['zucchini'] }
      : p.id === 'dad' ? { ...p, allergies: ['zucchini'] }
        : p,
);
const zucchini = { canonical: 'zucchini', amountPerServing: 0.25, unit: 'each', role: 'produce' as const };
const swap: PersonChange = { personId: 'daughter-4', food: 'mushrooms', action: 'swap', swap: zucchini };
const meal: Meal = { ...soup, personChanges: [swap] };
const summary = (flags: { kind: string; food: string }[]) => flags.map((f) => `${f.kind}:${f.food}`);

describe('a swapped-in food gets no won’t-eat box: it is only in the portions it was swapped in for', () => {
  it('mealFlags: no dislike for the swapped-in food, the allergy still warns', () => {
    expect(summary(mealFlags(meal, people))).toEqual(['allergy:zucchini', 'dislike:mushrooms']);
  });
  it('the same food in the recipe itself still gets its box', () => {
    const withZucchini: Meal = { ...meal, ingredients: [...meal.ingredients, { canonical: 'zucchini', amount: 1, unit: 'each', role: 'produce' }] };
    expect(summary(mealFlags(withZucchini, people))).toEqual(['allergy:zucchini', 'dislike:mushrooms', 'dislike:zucchini']);
  });
  it('the meal sheet’s and Favorites’ flags, and the draft’s, follow it', () => {
    expect(summary(flagsOf(meal, people))).toEqual(['allergy:zucchini', 'dislike:mushrooms']);
    const draft = { ...soup, personChanges: [swap] } as unknown as RecipeDraft;
    expect(summary(draftFlags(draft, people))).toEqual(['allergy:zucchini', 'dislike:mushrooms']);
  });
});
