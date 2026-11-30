import { describe, expect, it } from 'vitest';
import { swapAllergyCopy, swapAllergyFlags } from '@/lib/domain/flags';
import type { Person } from '@/lib/domain/types';
import { familyOfFive } from '@/lib/fixtures/household';

const people: Person[] = familyOfFive.map((p) => {
  if (p.id === 'daughter-4') return { ...p, allergies: ['tree nuts'] };
  if (p.id === 'son') return { ...p, allergies: ['sesame', 'zucchini'] };
  return p;
});
const copy = (food: string, how: 'typed' | 'picked') => swapAllergyCopy(swapAllergyFlags({ canonical: food }, people), people, food, how);
const SAFE = /safe|nut-free|allergen-free|no allergens|free of/i;

describe('the swap sheet’s allergy box names the food that was typed or picked, not the recipe', () => {
  it('a typed food', () => {
    expect(copy('walnuts', 'typed')).toEqual({
      head: 'Tree nut allergy: Daughter (4)',
      body: 'You typed walnuts, which matches this allergy, so it can’t be swapped in. Check every label.',
    });
  });
  it('a typed food that often has the allergen', () => {
    expect(copy('pesto', 'typed')?.body).toBe('You typed pesto, which often has nuts, so it can’t be swapped in. Check every label.');
  });
  it('a typed allergy outside the table', () => {
    expect(copy('zucchini', 'typed')?.body).toBe('You typed zucchini, which matches this allergy, so it can’t be swapped in. Check every label.');
  });
  it('a food that meets two allergies', () => {
    const c = copy('sesame almond bars', 'typed');
    expect(c?.head).toBe('Sesame allergy: Son · Tree nut allergy: Daughter (4)');
    expect(c?.body).toBe('You typed sesame almond bars, which matches these allergies, so it can’t be swapped in. Check every label.');
  });
  it('a picked idea', () => {
    expect(copy('zucchini', 'picked')?.body).toBe('You picked zucchini, which matches this allergy, so it can’t be swapped in. Check every label.');
  });
  it('never claims the recipe lists it, never says safe, and nothing when nobody is allergic', () => {
    for (const f of ['walnuts', 'pesto', 'zucchini', 'sesame almond bars']) {
      const c = copy(f, 'typed')!;
      expect(c.body).not.toMatch(/This recipe lists/);
      expect(`${c.head} ${c.body}`).not.toMatch(SAFE);
    }
    expect(copy('carrots', 'typed')).toBeNull();
  });
});
