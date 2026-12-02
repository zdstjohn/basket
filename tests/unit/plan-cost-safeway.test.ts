import { describe, expect, it } from 'vitest';
import type { IngredientLine, Meal } from '@/lib/domain/types';
import type { PriceRow } from '@/lib/list/prices';
import { familyOfFive } from '@/lib/fixtures/household';
import { weekCost } from '@/lib/plan/cost';
import type { ListInputs } from '@/lib/useWeekList';

const meal = (id: string, ingredients: IngredientLine[]): Meal => ({
  id, name: id, baseServings: 4, ingredients, vegSwap: null, everyoneVegetarian: false, isFavorite: true,
});
const guess = (canonical: string, store: PriceRow['store']): PriceRow => ({
  canonical, store, kind: 'count', centsPerBase: 120, source: 'ai',
});

const base = (over: Partial<ListInputs> = {}): ListInputs => ({
  entries: [],
  people: familyOfFive,
  staples: [],
  alwaysHave: [],
  itemState: {},
  itemStores: [['avocado', 'safeway']],
  categoryStore: {},
  prices: [guess('avocado', 'safeway')],
  locationId: '70100023',
  ...over,
});

const guac = meal('guac', [{ canonical: 'avocado', amount: 3, unit: '', role: 'produce' }]);

describe('weekCost with Safeway', () => {
  it('a Safeway food with a guessed price is counted and not unpriced', () => {
    const { cents, unpriced } = weekCost(base({ safeway: true }), [guac]);
    expect(unpriced.has('avocado')).toBe(false);
    expect(cents).toBeGreaterThan(0);
  });

  it('with the switch off the same food goes to Fred Meyer, which has no product for it: unpriced', () => {
    const { unpriced } = weekCost(base({ safeway: false }), [guac]);
    expect(unpriced.has('avocado')).toBe(true);
  });
});
