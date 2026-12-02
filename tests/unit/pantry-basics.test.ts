import { describe, expect, it } from 'vitest';
import { isBasic } from '@/lib/recipes/search/overlap';

describe('isBasic: salt and pepper lines follow the pantry-basics rule', () => {
  it.each(['salt & pepper', 'salt and pepper', 'ground pepper', 'salt, pepper', 'kosher salt and black pepper', 'salt'])('%s is a basic', (f) => {
    expect(isBasic(f)).toBe(true);
  });
  it.each(['bell pepper', 'salt and vinegar chips', 'pasta', 'balsamic reduction', 'parmesan', 'pepper jack and salt'])('%s is not', (f) => {
    expect(isBasic(f)).toBe(false);
  });
});
