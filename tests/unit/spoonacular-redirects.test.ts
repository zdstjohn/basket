// The owner's rule on the live paths: a page that redirects into spoonacular.com gives no facts. The backfill and
// Big sites never request spoonacular.com at all; a pasted link may (title and image only), judged by its final address.
// These run the real guarded fetch, with only the network (undici) and DNS mocked.
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { claimsFrom } from '../helpers/claims';

const { lookup, netFetch, getUser, getMyHousehold, single, search } = vi.hoisted(() => ({
  lookup: vi.fn(),
  netFetch: vi.fn(),
  getUser: vi.fn(),
  getMyHousehold: vi.fn(),
  single: vi.fn(),
  search: vi.fn(),
}));
const patches: Record<string, unknown>[] = [];

vi.mock('node:dns/promises', () => ({ lookup: (...a: unknown[]) => lookup(...a) }));
vi.mock('undici', () => ({
  fetch: (...a: unknown[]) => netFetch(...a),
  Agent: class {},
}));
vi.mock('@/lib/db/server', () => ({
  createServerClient: async () => ({
    auth: { getUser, getClaims: claimsFrom(getUser) },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: single }) }),
      update: (patch: Record<string, unknown>) => {
        patches.push(patch);
        const b = {
          eq: () => b,
          is: () => b,
          select: () => b,
          then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: [{ id: 'm' }], error: null }).then(ok),
        };
        return b;
      },
    }),
  }),
}));
vi.mock('@/lib/db/queries/household', () => ({ getMyHousehold: (...a: unknown[]) => getMyHousehold(...a) }));
vi.mock('@/lib/recipes/search/provider', async (orig) => ({
  ...(await orig<typeof import('@/lib/recipes/search/provider')>()),
  getWebSearch: () => ({ search }),
}));

import { POST as factsPost } from '@/app/api/meals/facts/route';
import { draftFromText } from '@/lib/ai/recipes';
import { familyOfFive } from '@/lib/fixtures/household';
import { resetFactsLimit } from '@/lib/recipes/facts-limit';
import { searchSites } from '@/lib/recipes/search';

const ID = '7f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b';
const page = `<script type="application/ld+json">${JSON.stringify({
  '@type': 'Recipe',
  name: 'Baked chicken tacos',
  image: 'https://img.example.test/tacos.jpg',
  recipeIngredient: ['1 lb chicken thighs', '12 corn tortillas', '1 yellow onion'],
  recipeInstructions: [{ '@type': 'HowToStep', text: 'Bake at 400F for 20 minutes.' }],
  totalTime: 'PT35M',
  aggregateRating: { ratingValue: 4.4, ratingCount: 90 },
})}</script>`;
const html = () => new Response(page, { status: 200, headers: { 'content-type': 'text/html' } });
const toSpoon = (location = 'https://spoonacular.com/recipes/baked-chicken-tacos-1') =>
  new Response(null, { status: 302, headers: { location } });
const requested = () => netFetch.mock.calls.map((c) => String(c[0]));

let quietErrors: MockInstance<typeof console.error>;

beforeEach(() => {
  vi.clearAllMocks();
  patches.length = 0;
  resetFactsLimit();
  delete process.env.RECIPE_SEARCH_FAKE;
  process.env.AI_FAKE = '1';
  lookup.mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);
  getUser.mockResolvedValue({ data: { user: { id: 'u1' } } });
  getMyHousehold.mockResolvedValue({ id: 'h1' });
  quietErrors = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => quietErrors.mockRestore());

describe('a page that redirects into spoonacular.com', () => {
  it('the facts backfill never requests spoonacular.com and stores no facts', async () => {
    single.mockResolvedValue({
      data: { id: ID, name: 'Chicken tacos', source_url: 'https://www.example.com/tacos', facts_checked_at: null },
      error: null,
    });
    netFetch.mockResolvedValueOnce(toSpoon()).mockResolvedValue(html());
    const res = await factsPost(new Request('http://x.test/api/meals/facts', { method: 'POST', body: JSON.stringify({ mealId: ID }) }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ found: false });
    expect(requested()).toEqual(['https://www.example.com/tacos']);
    for (const p of patches) {
      for (const col of ['steps', 'total_minutes', 'rating', 'rating_count']) expect(p).not.toHaveProperty(col);
    }
  });

  it('Big sites never requests spoonacular.com and offers nothing from it', async () => {
    search.mockResolvedValue([
      { url: 'https://www.allrecipes.com/recipe/1/tacos', title: 'Tacos' },
      { url: 'https://www.budgetbytes.com/tacos', title: 'More tacos' },
    ]);
    netFetch.mockImplementation(async (url: string) => (url.includes('allrecipes') ? toSpoon('https://www.spoonacular.com/x') : html()));
    const options = await searchSites('tacos');
    expect(requested().some((u) => u.includes('spoonacular'))).toBe(false);
    expect(options.map((o) => o.url)).toEqual(['https://www.budgetbytes.com/tacos']);
  });

  it('a pasted link that ends on spoonacular.com keeps its title and picture but none of its facts', async () => {
    netFetch.mockResolvedValueOnce(toSpoon()).mockResolvedValueOnce(html());
    const d = await draftFromText('https://notspoonacular.com/tacos', familyOfFive);
    expect(requested()).toEqual(['https://notspoonacular.com/tacos', 'https://spoonacular.com/recipes/baked-chicken-tacos-1']);
    expect(d.name).toBe('Baked chicken tacos');
    expect(d.photo?.url).toBe('https://img.example.test/tacos.jpg');
    expect(d.steps).toBeNull();
    expect(d.totalMinutes).toBeNull();
    expect(d.rating).toBeNull();
    expect(d.ratingCount).toBeNull();
    expect(d.likes).toBeNull();
    expect(d.method).toBe('oven'); // from the title alone
  });

  it('a pasted link that redirects elsewhere still keeps its page facts', async () => {
    netFetch.mockResolvedValueOnce(new Response(null, { status: 301, headers: { location: 'https://www.notspoonacular.com/tacos' } }))
      .mockResolvedValueOnce(html());
    const d = await draftFromText('https://notspoonacular.com/tacos', familyOfFive);
    expect(d.steps).toEqual(['Bake at 400F for 20 minutes.']);
    expect(d.totalMinutes).toBe(35);
    expect(d.rating).toBe(4.4);
  });
});
