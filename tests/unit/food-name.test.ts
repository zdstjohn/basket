import { describe, expect, it } from 'vitest';
import { formatQuantity, quantityOrCount } from '@/lib/domain/units';
import { cleanFoodName, cleanLines } from '@/lib/domain/food-name';

describe('cleanFoodName: the food keeps its name, prep words go', () => {
  it.each([
    ['pancetta, cut into strips', 'pancetta'],
    ['pancetta (or bacon), cut into strips', 'pancetta'],
    ['chicken breast, sliced into strips', 'chicken breast'],
    ['chicken breast sliced into thin strips', 'chicken breast'],
    ['carrots, cut into matchsticks', 'carrots'],
    ['bacon, cut into strips (or pancetta)', 'bacon'],
    ['tomatoes into 8ths', 'tomatoes'],
    ['tomatoes, cut into wedges', 'tomatoes'],
    ['some parmesan to serve', 'parmesan'],
    ['parmesan, for serving', 'parmesan'],
    ['parmesan cheese, to serve', 'parmesan cheese'],
    ['a handful of basil for garnish', 'basil'],
    ['onion, thinly sliced', 'onion'],
    ['yellow onion', 'yellow onion'],
    ['boneless chicken thighs', 'boneless chicken thighs'],
    ['sliced almonds', 'sliced almonds'],
    ['Pasta', 'pasta'],
    ['balsamic reduction', 'balsamic reduction'],
    ['ground pepper', 'ground pepper'],
    ['salt & pepper', 'salt & pepper'],
    ['salt and pepper', 'salt and pepper'],
  ])('%s -> %s', (raw, food) => {
    expect(cleanFoodName(raw)).toBe(food);
  });

  it.each(['into strips', 'cut into cubes', 'thinly sliced', 'into 8ths', 'to serve', 'for serving', 'some', 'finely chopped', '  ', ''])(
    'a name that is only prep words is no food: %j',
    (raw) => {
      expect(cleanFoodName(raw)).toBeNull();
    },
  );
});

describe('cleanLines', () => {
  const line = (canonical: string) => ({ canonical, amount: 1, unit: 'each', role: 'other' as const });
  it('tidies names and drops lines that are only prep words', () => {
    const out = cleanLines([line('into strips'), line('tomatoes into 8ths'), line('some parmesan to serve'), line('pasta')]);
    expect(out.map((l) => l.canonical)).toEqual(['tomatoes', 'parmesan', 'pasta']);
  });
});

describe('the suspicious rows found in production (canonical | unit), read the way the list reads them', () => {
  const rows: [string, string, string | null, string][] = [
    ['into strips', 'gr', null, ''],
    ['tomatoes into 8ths', 'large', 'tomatoes', '2 larges'],
    ['some parmesan to serve', 'servings', 'parmesan', '2 servings'],
    ['pasta', 'servings', 'pasta', '2 servings'],
    ['balsamic reduction', 'servings', 'balsamic reduction', '2 servings'],
    ['ground pepper', 'servings', 'ground pepper', '2 servings'],
    ['salt & pepper', 'servings', 'salt & pepper', '2 servings'],
    ['salt and pepper', 'servings', 'salt and pepper', '2 servings'],
  ];
  it.each(rows)('%s | %s', (canonical, unit, food, shown) => {
    expect(cleanFoodName(canonical)).toBe(food);
    if (food) expect(formatQuantity(quantityOrCount(2, unit))).toBe(shown);
  });
});
