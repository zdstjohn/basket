import { describe, expect, it } from 'vitest';
import { isBasic } from '@/lib/recipes/search/overlap';

describe('isBasic: salt and pepper lines follow the pantry-basics rule', () => {
  it.each(['salt & pepper', 'salt and pepper', 'ground pepper', 'kosher salt and black pepper', 'salt', 'salt and pepper and oil'])(
    '%s is a basic',
    (f) => {
      expect(isBasic(f)).toBe(true);
    },
  );
  it.each(['bell pepper', 'salt and lime', 'salt and lime juice', 'salt and vinegar chips', 'pasta', 'balsamic reduction', 'parmesan'])(
    '%s is not',
    (f) => {
      expect(isBasic(f)).toBe(false);
    },
  );
  it.each(['flour, all-purpose', 'olive oil, extra virgin', 'butter, unsalted', 'sugar, granulated'])(
    'a comma qualifier keeps the old answer: %s is still a basic',
    (f) => {
      expect(isBasic(f)).toBe(true);
    },
  );
});
