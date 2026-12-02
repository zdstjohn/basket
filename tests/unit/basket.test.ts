import { describe, expect, it } from 'vitest';
import { BASKET, basketEntry, roleOf } from '@/lib/sales/basket';
import { foodKey } from '@/lib/use-up/match';
import type { Role } from '@/lib/domain/types';

const ROLES: ReadonlySet<Role> = new Set<Role>(['meat', 'fish', 'veg_protein', 'produce', 'dairy', 'bakery', 'frozen', 'pantry', 'other']);
const nameWords = (s: string): string[] => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

describe('BASKET', () => {
  it('holds 110 to 130 foods', () => {
    expect(BASKET.length).toBeGreaterThanOrEqual(110);
    expect(BASKET.length).toBeLessThanOrEqual(130);
  });

  it('names each food once, in lower case, 1–60 characters, with a key', () => {
    expect(new Set(BASKET.map((b) => b.food)).size).toBe(BASKET.length);
    for (const b of BASKET) {
      expect(b.food).toBe(b.food.toLowerCase());
      expect(b.food.length).toBeGreaterThanOrEqual(1);
      expect(b.food.length).toBeLessThanOrEqual(60);
      expect(foodKey(b.food)).not.toBe('');
    }
  });

  it('searches with a term of 2–80 characters', () => {
    for (const b of BASKET) {
      expect(b.term.length).toBeGreaterThanOrEqual(2);
      expect(b.term.length).toBeLessThanOrEqual(80);
    }
  });

  it('uses live roles, with at least ten each of meat and fish, produce, dairy and pantry', () => {
    for (const b of BASKET) expect(ROLES.has(b.role)).toBe(true);
    const count = (...roles: Role[]) => BASKET.filter((b) => roles.includes(b.role)).length;
    expect(count('meat', 'fish')).toBeGreaterThanOrEqual(10);
    expect(count('produce')).toBeGreaterThanOrEqual(10);
    expect(count('dairy')).toBeGreaterThanOrEqual(10);
    expect(count('pantry')).toBeGreaterThanOrEqual(10);
  });

  it('has the foods the fake sale store and the screens rely on', () => {
    for (const f of ['chicken thighs', 'bell peppers', 'eggs', 'black beans', 'milk', 'pasta']) {
      expect(basketEntry(f), f).toBeDefined();
    }
  });

  it('gives no empty match and no empty avoid word', () => {
    for (const b of BASKET) {
      if (b.match !== undefined) expect(nameWords(b.match).length).toBeGreaterThan(0);
      for (const w of b.avoid ?? []) expect(nameWords(w)).toEqual([w]);
    }
  });
});

describe('basketEntry and roleOf', () => {
  it('finds a food and its search term', () => {
    expect(basketEntry('pasta')!.term).toBe('penne pasta');
  });

  it('reads a food no longer in the basket as pantry', () => {
    expect(roleOf('zzz')).toBe('pantry');
    expect(roleOf('tofu')).toBe('veg_protein');
    expect(roleOf('salmon')).toBe('fish');
  });
});

describe('match and avoid (P6)', () => {
  it('searches "canned black beans" but matches on the food itself', () => {
    const b = basketEntry('black beans')!;
    expect(b.term).toBe('canned black beans');
    expect(b.match ?? b.food).toBe('black beans');
  });

  it('matches by the words a real product name has', () => {
    expect(basketEntry('white beans')).toMatchObject({ term: 'cannellini beans', match: 'cannellini beans' });
    expect(basketEntry('romaine lettuce')!.match).toBe('romaine');
    expect(basketEntry('steak')).toMatchObject({ term: 'sirloin steak', match: 'sirloin' });
    expect(basketEntry('canned tomatoes')).toMatchObject({ term: 'diced tomatoes', match: 'tomatoes' });
  });

  it('never lets "Milk Chocolate" or "Butter Crackers" stand for milk or butter', () => {
    const hit = (food: string, name: string) => nameWords(name).some((w) => basketEntry(food)!.avoid!.includes(w));
    expect(hit('milk', 'Kroger Milk Chocolate Chips')).toBe(true);
    expect(hit('milk', 'Silk Unsweetened Almond Milk')).toBe(true);
    expect(hit('butter', 'Ritz Butter Crackers')).toBe(true);
    expect(hit('milk', 'Kroger Vitamin D Whole Milk')).toBe(false);
    expect(hit('butter', 'Kroger Salted Butter Sticks')).toBe(false);
  });

  const AVOID: Record<string, string[]> = {
    milk: ['chocolate', 'coconut', 'almond', 'oat', 'soy', 'condensed', 'evaporated', 'powdered'],
    butter: ['peanut', 'almond', 'apple', 'cookie', 'cookies', 'cracker', 'crackers', 'popcorn', 'spray', 'cups'],
    eggs: ['noodles', 'roll', 'rolls', 'nog', 'substitute'],
    rice: ['krispies', 'cake', 'cakes', 'pudding', 'noodles', 'vinegar', 'mix'],
    apples: ['juice', 'sauce', 'chips', 'cider', 'pie'],
    oranges: ['juice', 'chicken', 'marmalade', 'soda'],
    lemons: ['juice', 'lemonade', 'pepper', 'curd'],
    limes: ['juice', 'chips'],
    garlic: ['bread', 'powder', 'salt', 'sauce', 'knots', 'toast'],
    ginger: ['ale', 'snaps', 'beer', 'dressing', 'cookies'],
    corn: ['chips', 'flakes', 'starch', 'dog', 'dogs', 'muffin', 'syrup', 'tortillas'],
    'frozen corn': ['chips', 'flakes', 'starch', 'dog', 'dogs', 'muffin', 'syrup', 'tortillas'],
    'canned corn': ['chips', 'flakes', 'starch', 'dog', 'dogs', 'muffin', 'syrup', 'tortillas'],
    ham: ['sandwich', 'salad'],
    bacon: ['bits', 'salad', 'dressing', 'crumbles', 'flavored'],
    salmon: ['burger', 'burgers', 'jerky', 'dip'],
    'cheddar cheese': ['crackers', 'sauce', 'soup', 'puffs', 'popcorn'],
    'peanut butter': ['cups', 'crackers', 'cookies', 'filled', 'pretzels'],
    'coconut milk': ['beverage'],
  };

  it.each(Object.entries(AVOID))('%s avoids at least its listed words', (food, words) => {
    expect(basketEntry(food)!.avoid).toEqual(expect.arrayContaining(words));
  });
});
