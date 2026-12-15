import { describe, expect, it } from 'vitest';
import { BREAKFASTS, LUNCH_MAINS, LUNCH_SIDES, LUNCH_SNACKS } from '@/lib/domain/basic-picks';
import { COMMON_ALLERGENS } from '@/lib/domain/families';
import { pickAllergyLines } from '@/lib/week/basics-copy';
import type { Person } from '@/lib/domain/types';

// Every built-in pick, by name, and the common allergens that give it an allergy line.
// Read by a person. A new pick fails here until someone has thought about it.
const TABLE: Record<string, string[]> = {
  'Oatmeal with berries': ['milk'],
  'Eggs, toast and bacon': ['eggs', 'wheat'],
  'Cereal and milk': ['milk', 'wheat'],
  'Yogurt and granola': ['milk', 'peanuts', 'tree nuts'], // 0.8.2: granola often has peanuts
  'Bagels and cream cheese': ['milk', 'sesame', 'wheat'], // 0.8.2: bagels often have sesame
  'Frozen waffles': ['eggs', 'milk', 'wheat'],
  'Smoothies': ['milk'],
  'Peanut butter toast': ['peanuts', 'wheat'],
  'Turkey sandwich': ['milk', 'wheat'],
  'Cheese quesadilla': ['milk', 'wheat'],
  'PB&J': ['peanuts', 'wheat'],
  'Hummus and pita': ['sesame', 'wheat'],
  'Bagel and cream cheese': ['milk', 'sesame', 'wheat'],
  'Pasta salad': ['wheat'],
  'Dinner leftovers': [],
  'Apple': [],
  'Banana': [],
  'Grapes': [],
  'Baby carrots': [],
  'Cucumber slices': [],
  'Yogurt': ['milk'],
  'Cheese stick': ['milk'],
  'Hard-boiled egg': ['eggs'],
  'Granola bar': ['peanuts', 'tree nuts'],
  'Pretzels': ['wheat'],
  'Popcorn': [],
  'Crackers': ['wheat'],
  'Trail mix': ['peanuts', 'tree nuts'],
  'Fruit leather': [],
};

const all = [...BREAKFASTS, ...LUNCH_MAINS, ...LUNCH_SIDES, ...LUNCH_SNACKS];
const allergic = (a: string): Person => ({ id: 'kid', name: 'Kid', age: 5, diet: 'none', appetite: 1, dislikes: [], allergies: [a] });

describe('the allergen table for built-in picks', () => {
  it('has a row for every built-in pick and none for a pick that is gone', () => {
    expect(Object.keys(TABLE).sort()).toEqual(all.map((p) => p.name).sort());
  });
  it.each(all.map((p) => [p.name, p] as const))('%s', (name, pick) => {
    const hit = COMMON_ALLERGENS.filter((a) => {
      const who = allergic(a);
      return pickAllergyLines(pick, [who], [who]).some((l) => l.kind === 'allergy');
    });
    expect([...hit].sort()).toEqual([...TABLE[name]].sort());
  });
});
