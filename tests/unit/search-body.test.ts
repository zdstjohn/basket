import { describe, expect, it } from 'vitest';
import { SearchBodySchema } from '@/lib/ai/schemas';

describe('SearchBodySchema', () => {
  it('takes a page from 0 to 4, and 0 when none is sent', () => {
    expect(SearchBodySchema.parse({ query: 'curry', source: 'sites' }).page).toBe(0);
    expect(SearchBodySchema.parse({ query: 'curry', source: 'sites', page: 4 }).page).toBe(4);
    expect(SearchBodySchema.safeParse({ query: 'curry', source: 'sites', page: 5 }).success).toBe(false);
    expect(SearchBodySchema.safeParse({ query: 'curry', source: 'sites', page: -1 }).success).toBe(false);
    expect(SearchBodySchema.safeParse({ query: 'curry', source: 'sites', page: 1.5 }).success).toBe(false);
  });
});
