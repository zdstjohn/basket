import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ImportError } from '@/lib/recipes/import-url';

const getUser = vi.fn();
const getMyHousehold = vi.fn();
const fetchRecipePage = vi.fn();
const single = vi.fn();
const updateResult = vi.fn();
const updates: { patch: Record<string, unknown>; filters: [string, string, unknown][] }[] = [];

vi.mock('@/lib/db/server', () => ({
  createServerClient: async () => ({
    auth: { getUser },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: single }) }),
      update: (patch: Record<string, unknown>) => {
        const rec = { patch, filters: [] as [string, string, unknown][] };
        updates.push(rec);
        const b = {
          eq: (c: string, v: unknown) => (rec.filters.push(['eq', c, v]), b),
          is: (c: string, v: unknown) => (rec.filters.push(['is', c, v]), b),
          then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(updateResult()).then(ok, bad),
        };
        return b;
      },
    }),
  }),
}));
vi.mock('@/lib/db/queries/household', () => ({ getMyHousehold: (...a: unknown[]) => getMyHousehold(...a) }));
vi.mock('@/lib/recipes/import-url', async (orig) => ({
  ...(await orig<typeof import('@/lib/recipes/import-url')>()),
  fetchRecipePage: (...a: unknown[]) => fetchRecipePage(...a),
}));

import { POST, maxDuration } from '@/app/api/meals/facts/route';
import { resetFactsLimit, takeFactsSlot } from '@/lib/recipes/facts-limit';

const ID = '7f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b';
const STEP_ONE = 'Simmer the secret-sauce onions gently for 12 minutes.';
const STEP_TWO = 'Stir in the cream and season well.';

const page = (rating: Record<string, unknown> = { ratingValue: 4.6, ratingCount: 212 }) => `<html><head>
<script type="application/ld+json">${JSON.stringify({
  '@context': 'https://schema.org',
  '@type': 'Recipe',
  name: 'Mushroom soup',
  recipeIngredient: ['1 lb mushrooms'],
  recipeInstructions: [{ '@type': 'HowToStep', text: STEP_ONE }, { '@type': 'HowToStep', text: STEP_TWO }],
  totalTime: 'PT45M',
  aggregateRating: rating,
})}</script></head><body></body></html>`;

const req = (body: unknown) =>
  new Request('http://x.test/api/meals/facts', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
const row = (over: Record<string, unknown> = {}) => ({
  data: { id: ID, name: 'Mushroom soup', source_url: 'https://www.example.com/soup', facts_checked_at: null, ...over },
  error: null,
});

const factColumn = (u: (typeof updates)[number]) => Object.keys(u.patch)[0];
const checkedUpdates = () => updates.filter((u) => 'facts_checked_at' in u.patch);

let log: ReturnType<typeof vi.spyOn>;
let err: ReturnType<typeof vi.spyOn>;
let warn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.clearAllMocks();
  updates.length = 0;
  resetFactsLimit();
  getUser.mockResolvedValue({ data: { user: { id: 'u1' } } });
  getMyHousehold.mockResolvedValue({ id: 'h1' });
  single.mockResolvedValue(row());
  updateResult.mockReturnValue({ data: null, error: null });
  fetchRecipePage.mockResolvedValue(page());
  log = vi.spyOn(console, 'log').mockImplementation(() => {});
  err = vi.spyOn(console, 'error').mockImplementation(() => {});
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  // No log line ever holds a step's text, whatever happened.
  for (const spy of [log, err, warn]) {
    for (const call of spy.mock.calls) {
      const text = call.map(String).join(' ');
      expect(text).not.toContain('secret-sauce');
      expect(text).not.toContain('cream');
      expect(text).toMatch(/^meal facts \S+$/);
    }
    spy.mockRestore();
  }
});

describe('POST /api/meals/facts', () => {
  it('allows 20 seconds', () => {
    expect(maxDuration).toBe(20);
  });

  it('writes each fact by its own update, only where that column is still empty, then marks the meal checked', async () => {
    const res = await POST(req({ mealId: ID }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ found: true });
    expect(fetchRecipePage).toHaveBeenCalledTimes(1);
    expect(fetchRecipePage).toHaveBeenCalledWith('https://www.example.com/soup');

    const facts = updates.slice(0, -1);
    expect(facts.map(factColumn).sort()).toEqual(['method', 'rating', 'rating_count', 'steps', 'total_minutes']);
    for (const u of facts) {
      const col = factColumn(u);
      expect(Object.keys(u.patch)).toEqual([col]);
      expect(u.filters).toContainEqual(['eq', 'id', ID]);
      expect(u.filters).toContainEqual(['is', col, null]);
      expect(u.filters).toContainEqual(['eq', 'source_url', 'https://www.example.com/soup']);
    }
    // Steps are written last, so a failed write before them leaves the meal looking unfilled to the browser.
    expect(factColumn(facts[facts.length - 1])).toBe('steps');
    const byCol = Object.fromEntries(facts.map((u) => [factColumn(u), u.patch[factColumn(u)]]));
    expect(byCol).toEqual({ steps: [STEP_ONE, STEP_TWO], total_minutes: 45, method: 'stovetop', rating: 4.6, rating_count: 212 });

    const last = updates[updates.length - 1];
    expect(Object.keys(last.patch)).toEqual(['facts_checked_at']);
    expect(typeof last.patch.facts_checked_at).toBe('string');
    expect(last.filters).toContainEqual(['eq', 'id', ID]);
    expect(last.filters).toContainEqual(['eq', 'source_url', 'https://www.example.com/soup']);
  });

  it('leaves out a rating of 9.2 with no scale, and still writes the rest', async () => {
    fetchRecipePage.mockResolvedValue(page({ ratingValue: 9.2, ratingCount: 30 }));
    const res = await POST(req({ mealId: ID }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ found: true });
    const cols = updates.map(factColumn);
    expect(cols).not.toContain('rating');
    expect(cols).toEqual(expect.arrayContaining(['steps', 'total_minutes', 'method', 'rating_count', 'facts_checked_at']));
  });

  it('never overwrites a time the meal already has: its update still needs the column to be empty', async () => {
    single.mockResolvedValue(row({ total_minutes: 20 }));
    const res = await POST(req({ mealId: ID }));
    expect(res.status).toBe(200);
    const minutes = updates.find((u) => factColumn(u) === 'total_minutes');
    expect(minutes?.filters).toContainEqual(['is', 'total_minutes', null]);
  });

  it('does not fetch a meal already checked', async () => {
    single.mockResolvedValue(row({ facts_checked_at: '2026-11-01T00:00:00Z' }));
    const res = await POST(req({ mealId: ID }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ found: false });
    expect(fetchRecipePage).not.toHaveBeenCalled();
    expect(updates).toHaveLength(0);
  });

  it('does not fetch a meal with no link, and marks it checked', async () => {
    single.mockResolvedValue(row({ source_url: null }));
    const res = await POST(req({ mealId: ID }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ found: false });
    expect(fetchRecipePage).not.toHaveBeenCalled();
    expect(updates.map(factColumn)).toEqual(['facts_checked_at']);
    expect(updates[0].filters).toContainEqual(['is', 'source_url', null]);
  });

  it.each(['https://spoonacular.com/recipes/soup-123', 'https://www.spoonacular.com/soup', 'https://api.spoonacular.com/recipes/1'])(
    'never fetches a Spoonacular page (%s), and marks the meal checked',
    async (url) => {
      single.mockResolvedValue(row({ source_url: url }));
      const res = await POST(req({ mealId: ID }));
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ found: false });
      expect(fetchRecipePage).not.toHaveBeenCalled();
      expect(updates.map(factColumn)).toEqual(['facts_checked_at']);
    },
  );

  it('still fetches a site whose name only ends in "spoonacular.com"', async () => {
    single.mockResolvedValue(row({ source_url: 'https://notspoonacular.com/soup' }));
    await POST(req({ mealId: ID }));
    expect(fetchRecipePage).toHaveBeenCalledTimes(1);
  });

  it('marks the meal checked when the page cannot be fetched', async () => {
    fetchRecipePage.mockRejectedValue(new ImportError('fetch_failed', 'http 500', 500));
    const res = await POST(req({ mealId: ID }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ found: false });
    expect(updates.map(factColumn)).toEqual(['facts_checked_at']);
    expect(err).toHaveBeenCalledWith('meal facts fetch_failed');
  });

  it('marks the meal checked when the page has no recipe on it', async () => {
    fetchRecipePage.mockResolvedValue('<html><body>Just a blog</body></html>');
    const res = await POST(req({ mealId: ID }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ found: false });
    expect(updates.map(factColumn)).toEqual(['facts_checked_at']);
  });

  it('404 when the meal is not there for this user', async () => {
    single.mockResolvedValue({ data: null, error: null });
    const res = await POST(req({ mealId: ID }));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not_found' });
    expect(fetchRecipePage).not.toHaveBeenCalled();
  });

  it.each([[{}], [{ mealId: 'm1' }], [{ mealId: 42 }], [null]])('400 for a body that is not a meal id: %j', async (body) => {
    const res = await POST(req(body));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'bad_request' });
  });

  it('401 when signed out', async () => {
    getUser.mockResolvedValue({ data: { user: null } });
    const res = await POST(req({ mealId: ID }));
    expect(res.status).toBe(401);
    expect(fetchRecipePage).not.toHaveBeenCalled();
  });

  it('503 and nothing marked when the meal cannot be read', async () => {
    single.mockResolvedValue({ data: null, error: { message: 'down' } });
    const res = await POST(req({ mealId: ID }));
    expect(res.status).toBe(503);
    expect(updates).toHaveLength(0);
  });

  it('503 and not marked checked when a write fails, so a later visit tries again', async () => {
    updateResult.mockReturnValueOnce({ data: null, error: { message: 'down' } });
    const res = await POST(req({ mealId: ID }));
    expect(res.status).toBe(503);
    expect(checkedUpdates()).toHaveLength(0);
    expect(err).toHaveBeenCalledWith('meal facts write_failed');
  });

  it('429 without fetching or marking the meal once the household has read 30 pages this hour', async () => {
    for (let i = 0; i < 30; i++) expect(takeFactsSlot('h1')).toBe(true);
    const res = await POST(req({ mealId: ID }));
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('600');
    expect(await res.json()).toEqual({ error: 'slow_down' });
    expect(fetchRecipePage).not.toHaveBeenCalled();
    expect(updates).toHaveLength(0);
    expect(err).toHaveBeenCalledWith('meal facts slow_down');
  });

  it('counts each household on its own, and only reads that fetch', async () => {
    for (let i = 0; i < 30; i++) takeFactsSlot('other');
    single.mockResolvedValue(row({ source_url: null }));
    await POST(req({ mealId: ID }));
    expect(takeFactsSlot('h1')).toBe(true); // a meal with no link took no slot
    single.mockResolvedValue(row());
    expect((await POST(req({ mealId: ID }))).status).toBe(200);
  });

  it('a failed write before the steps leaves the steps unwritten, so the browser asks again later', async () => {
    updateResult.mockReturnValueOnce({ data: null, error: null }).mockReturnValueOnce({ data: null, error: { message: 'down' } });
    const res = await POST(req({ mealId: ID }));
    expect(res.status).toBe(503);
    expect(updates.map(factColumn)).not.toContain('steps');
    expect(checkedUpdates()).toHaveLength(0);
  });

  it('is not found when only the title gave a method', async () => {
    single.mockResolvedValue(row({ name: 'Slow cooker chili' }));
    fetchRecipePage.mockResolvedValue(
      `<script type="application/ld+json">${JSON.stringify({ '@type': 'Recipe', name: 'Chili', recipeIngredient: ['beans'] })}</script>`,
    );
    const res = await POST(req({ mealId: ID }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ found: false });
    expect(updates.map(factColumn)).toEqual(['method', 'facts_checked_at']);
    expect(updates[0].patch).toEqual({ method: 'slow_cooker' });
  });

  it('marks a meal checked, not found, when every fact on the page cleans away', async () => {
    fetchRecipePage.mockResolvedValue(
      `<script type="application/ld+json">${JSON.stringify({
        '@type': 'Recipe',
        name: 'Soup',
        recipeInstructions: ['<br>', '   '],
        totalTime: 'P3DT1H',
        aggregateRating: { ratingValue: 92, ratingCount: -4 },
      })}</script>`,
    );
    const res = await POST(req({ mealId: ID }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ found: false });
    expect(updates.map(factColumn)).toEqual(['facts_checked_at']);
  });

  it('logs "meal facts unreadable" when reading the page throws something else, and still marks the meal', async () => {
    fetchRecipePage.mockRejectedValue(new RangeError('Invalid code point'));
    const res = await POST(req({ mealId: ID }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ found: false });
    expect(err).toHaveBeenCalledWith('meal facts unreadable');
    expect(updates.map(factColumn)).toEqual(['facts_checked_at']);
  });
});
