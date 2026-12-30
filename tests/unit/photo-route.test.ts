import { beforeEach, describe, expect, it, vi } from 'vitest';
import { claimsFrom } from '../helpers/claims';
import { ImportError } from '@/lib/recipes/import-url';

const getUser = vi.fn();
const getMyHousehold = vi.fn();
const single = vi.fn();
const changed = vi.fn();
const page = vi.fn();
const bytes = vi.fn();
const makePreview = vi.fn();
const updates: { patch: Record<string, unknown>; filters: [string, string, unknown][] }[] = [];

vi.mock('@/lib/db/server', () => ({
  createServerClient: async () => ({
    auth: { getUser, getClaims: claimsFrom(getUser) },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: single }) }),
      update: (patch: Record<string, unknown>) => {
        const rec = { patch, filters: [] as [string, string, unknown][] };
        updates.push(rec);
        const b = {
          eq: (c: string, v: unknown) => (rec.filters.push(['eq', c, v]), b),
          is: (c: string, v: unknown) => (rec.filters.push(['is', c, v]), b),
          select: () => changed(),
        };
        return b;
      },
    }),
  }),
}));
vi.mock('@/lib/db/queries/household', () => ({ getMyHousehold: (...a: unknown[]) => getMyHousehold(...a) }));
vi.mock('@/lib/photos/preview', () => ({ makePreview: (...a: unknown[]) => makePreview(...a) }));
vi.mock('@/lib/recipes/import-url', async (orig) => ({
  ...(await orig<typeof import('@/lib/recipes/import-url')>()),
  fetchRecipePageAt: (...a: unknown[]) => page(...a),
  fetchPublicBytes: (...a: unknown[]) => bytes(...a),
}));

import { POST } from '@/app/api/meals/photo/route';
import { resetPreviewLimit } from '@/lib/photos/preview-limit';
import { resetFactsLimit } from '@/lib/recipes/facts-limit';

const ID = '7f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b';
const LINK = 'https://www.example.com/soup';
const OLD = 'https://img.spoonacular.com/recipes/1-636x393.jpg';
const OWN = 'https://www.example.com/soup.jpg';
const row = (over: Record<string, unknown> = {}) => ({ data: { id: ID, source_url: LINK, photo_path: null, photo_url: OLD, photo_width: 636, ...over }, error: null });
const html = (image: string) =>
  `<script type="application/ld+json">${JSON.stringify({ '@type': 'Recipe', name: 'Soup', recipeIngredient: ['1 onion'], image })}</script>`;
const ask = async (mealId: unknown = ID) => {
  const res = await POST(new Request('http://x.test/api/meals/photo', { method: 'POST', body: JSON.stringify({ mealId }), headers: { 'content-type': 'application/json' } }));
  return { status: res.status, body: await res.json() };
};

beforeEach(() => {
  vi.clearAllMocks();
  updates.length = 0;
  resetPreviewLimit();
  resetFactsLimit();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  getUser.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null });
  getMyHousehold.mockResolvedValue({ id: 'h1' });
  single.mockResolvedValue(row());
  page.mockResolvedValue({ html: html(OWN), finalUrl: LINK });
  bytes.mockResolvedValue(new Uint8Array([1]));
  makePreview.mockResolvedValue({ preview: 'data:image/webp;base64,AA', width: 1200 });
  changed.mockResolvedValue({ data: [{ id: ID }], error: null });
});

describe('POST /api/meals/photo', () => {
  it("takes the recipe page's own wider photo and its credit, only while photo and link are the ones it read", async () => {
    expect(await ask()).toEqual({ status: 200, body: { better: true } });
    expect(updates).toEqual([{
      patch: { photo_url: OWN, photo_preview: 'data:image/webp;base64,AA', photo_width: 1200, photo_credit: 'example.com', photo_credit_url: LINK },
      filters: [['eq', 'id', ID], ['eq', 'photo_url', OLD], ['eq', 'source_url', LINK], ['is', 'photo_path', null]],
    }]);
  });

  it.each([
    ["the family's own photo", { photo_path: 'h1/a.jpg' }],
    ['a photo from another site', { photo_url: OWN }],
    ['one that is wide enough', { photo_width: 1024 }],
    ['one not measured yet', { photo_width: null }],
    ['a dinner with no page', { source_url: null }],
    ['a page on Spoonacular', { source_url: 'https://spoonacular.com/soup-1' }],
  ])('leaves %s alone and reads nothing', async (_name, over) => {
    single.mockResolvedValue(row(over));
    expect(await ask()).toEqual({ status: 200, body: { better: false } });
    expect(page).not.toHaveBeenCalled();
    expect(updates).toEqual([]);
  });

  it('keeps the old photo when the page has none, a smaller one, or cannot be read', async () => {
    page.mockResolvedValueOnce({ html: '<p>No recipe</p>', finalUrl: LINK });
    expect((await ask()).body).toEqual({ better: false });
    makePreview.mockResolvedValueOnce({ preview: 'x', width: 600 });
    expect((await ask()).body).toEqual({ better: false });
    page.mockRejectedValueOnce(new ImportError('timeout'));
    expect((await ask()).body).toEqual({ better: false });
    expect(updates).toEqual([]);
  });

  it('refuses a bad request, a dinner that is not theirs, and more than its share in an hour', async () => {
    expect((await ask('nope')).status).toBe(400);
    single.mockResolvedValueOnce({ data: null, error: null });
    expect((await ask()).status).toBe(404);
    page.mockResolvedValue({ html: '', finalUrl: LINK });
    for (let i = 0; i < 30; i++) await ask();
    expect((await ask()).status).toBe(429);
  });
});
