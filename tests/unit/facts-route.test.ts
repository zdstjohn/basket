import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { claimsFrom } from '../helpers/claims';
import { ImportError } from '@/lib/recipes/import-url';

const getUser = vi.fn();
const getMyHousehold = vi.fn();
const fetchRecipePage = vi.fn();
const single = vi.fn();
const updateResult = vi.fn();
interface Update {
  patch: Record<string, unknown>;
  filters: [string, string, unknown][];
  /** Asked for the rows it changed (`.select()`). */
  returning: boolean;
  result: { data: unknown; error: unknown } | null;
}
const updates: Update[] = [];

vi.mock('@/lib/db/server', () => ({
  createServerClient: async () => ({
    auth: { getUser, getClaims: claimsFrom(getUser) },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: single }) }),
      update: (patch: Record<string, unknown>) => {
        const rec: Update = { patch, filters: [], returning: false, result: null };
        updates.push(rec);
        const b = {
          eq: (c: string, v: unknown) => (rec.filters.push(['eq', c, v]), b),
          is: (c: string, v: unknown) => (rec.filters.push(['is', c, v]), b),
          select: () => ((rec.returning = true), b),
          then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => {
            rec.result = updateResult() as Update['result'];
            return Promise.resolve(rec.result).then(ok, bad);
          },
        };
        return b;
      },
    }),
  }),
}));
const refreshPrep = vi.fn();
vi.mock('@/lib/db/queries/meals', () => ({ refreshPrep: (...a: unknown[]) => refreshPrep(...a) }));
vi.mock('@/lib/db/queries/household', () => ({ getMyHousehold: (...a: unknown[]) => getMyHousehold(...a) }));
vi.mock('@/lib/recipes/import-url', async (orig) => ({
  ...(await orig<typeof import('@/lib/recipes/import-url')>()),
  fetchRecipePage: (...a: unknown[]) => fetchRecipePage(...a),
  // The refusing reader answers what the page mock answers, at the address asked for.
  fetchRecipePageAt: async (...a: unknown[]) => ({ html: await fetchRecipePage(...a), finalUrl: a[0] }),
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
const columns = (u: (typeof updates)[number]) => Object.keys(u.patch).sort();
/** Updates that marked the meal checked and went through (no error, and a returning update that changed a row). */
const checkedUpdates = () =>
  updates.filter(
    (u) =>
      'facts_checked_at' in u.patch &&
      u.result !== null &&
      !u.result.error &&
      !(u.returning && Array.isArray(u.result.data) && u.result.data.length === 0),
  );
const matched = { data: [{ id: ID }], error: null };
const matchedNone = { data: [], error: null };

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
  updateResult.mockReturnValue(matched);
  refreshPrep.mockResolvedValue(undefined);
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

  it('writes every fact and the check in one update, each fact only where its column is still empty', async () => {
    const res = await POST(req({ mealId: ID }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ found: true });
    expect(fetchRecipePage).toHaveBeenCalledTimes(1);
    expect(fetchRecipePage).toHaveBeenCalledWith('https://www.example.com/soup');

    // One write, so open screens reload once, not six times.
    expect(updates).toHaveLength(1);
    const [u] = updates;
    expect(columns(u)).toEqual(['facts_checked_at', 'method', 'rating', 'rating_count', 'steps', 'total_minutes']);
    const { facts_checked_at: checked, ...facts } = u.patch;
    expect(typeof checked).toBe('string');
    expect(facts).toEqual({ steps: [STEP_ONE, STEP_TWO], total_minutes: 45, method: 'stovetop', rating: 4.6, rating_count: 212 });
    expect(u.filters).toContainEqual(['eq', 'id', ID]);
    expect(u.filters).toContainEqual(['eq', 'source_url', 'https://www.example.com/soup']);
    for (const col of Object.keys(facts)) expect(u.filters).toContainEqual(['is', col, null]);
    expect(u.returning).toBe(true);
  });

  it('when a column got filled meanwhile (the one update matches no row), writes each fact on its own, then marks checked', async () => {
    updateResult.mockReturnValueOnce(matchedNone);
    const res = await POST(req({ mealId: ID }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ found: true });

    const loop = updates.slice(1, -1);
    expect(loop.map(factColumn).sort()).toEqual(['method', 'rating', 'rating_count', 'steps', 'total_minutes']);
    for (const u of loop) {
      const col = factColumn(u);
      expect(Object.keys(u.patch)).toEqual([col]);
      expect(u.filters).toContainEqual(['eq', 'id', ID]);
      expect(u.filters).toContainEqual(['is', col, null]);
      expect(u.filters).toContainEqual(['eq', 'source_url', 'https://www.example.com/soup']);
    }
    // Steps are written last, so a failed write before them leaves the meal looking unfilled to the browser.
    expect(factColumn(loop[loop.length - 1])).toBe('steps');

    const last = updates[updates.length - 1];
    expect(Object.keys(last.patch)).toEqual(['facts_checked_at']);
    expect(last.filters).toContainEqual(['eq', 'id', ID]);
    expect(last.filters).toContainEqual(['eq', 'source_url', 'https://www.example.com/soup']);
  });

  it('leaves out a rating of 9.2 with no scale, and still writes the rest', async () => {
    fetchRecipePage.mockResolvedValue(page({ ratingValue: 9.2, ratingCount: 30 }));
    const res = await POST(req({ mealId: ID }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ found: true });
    expect(updates).toHaveLength(1);
    expect(columns(updates[0])).toEqual(['facts_checked_at', 'method', 'rating_count', 'steps', 'total_minutes']);
  });

  it('never overwrites a time the meal already has: its update still needs the column to be empty', async () => {
    single.mockResolvedValue(row({ total_minutes: 20 }));
    const res = await POST(req({ mealId: ID }));
    expect(res.status).toBe(200);
    expect(updates[0].patch).toHaveProperty('total_minutes');
    expect(updates[0].filters).toContainEqual(['is', 'total_minutes', null]);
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

  // Audit, Dec 21: these sites refuse every server request, so asking only used up the visit's three reads.
  it.each(['https://www.foodnetwork.com/recipes/salmon', 'https://www.allrecipes.com/recipe/1/dough'])(
    'never fetches a site that refuses servers (%s), and marks the meal checked',
    async (url) => {
      single.mockResolvedValue(row({ source_url: url }));
      const res = await POST(req({ mealId: ID }));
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

  it.each([
    ['a 404', new ImportError('fetch_failed', 'http 404', 404), 'fetch_failed:404:www.example.com'],
    ['a 410', new ImportError('fetch_failed', 'http 410', 410), 'fetch_failed:410:www.example.com'],
    ['a blocked host', new ImportError('blocked_host'), 'blocked_host:none:www.example.com'],
    ['a page that is not HTML', new ImportError('not_html'), 'not_html:none:www.example.com'],
    ['a page too large', new ImportError('too_large'), 'too_large:none:www.example.com'],
  ])('marks the meal checked on a definite answer: %s', async (_what, e, code) => {
    fetchRecipePage.mockRejectedValue(e);
    const res = await POST(req({ mealId: ID }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ found: false });
    expect(updates.map(factColumn)).toEqual(['facts_checked_at']);
    expect(err).toHaveBeenCalledWith(`meal facts ${code}`);
  });

  it.each([
    ['a timeout', new ImportError('timeout'), 'timeout:none:www.example.com'],
    ['a 500', new ImportError('fetch_failed', 'http 500', 500), 'fetch_failed:500:www.example.com'],
    ['a 503', new ImportError('fetch_failed', 'http 503', 503), 'fetch_failed:503:www.example.com'],
    ['a 429 from the site', new ImportError('fetch_failed', 'http 429', 429), 'fetch_failed:429:www.example.com'],
    ['a network error', new ImportError('fetch_failed', 'dns lookup failed'), 'fetch_failed:none:www.example.com'],
  ])('does not mark the meal checked on %s, so a later visit tries again; the read still counts', async (_what, e, code) => {
    fetchRecipePage.mockRejectedValue(e);
    const res = await POST(req({ mealId: ID }));
    expect(res.status).toBe(200);
    // `later` lets the phone try other meals first for a while (audit, Dec 21).
    expect(await res.json()).toEqual({ found: false, later: true });
    expect(updates).toHaveLength(0);
    expect(err).toHaveBeenCalledWith(`meal facts ${code}`);
    // The throttle still counted this read: 29 more fit this hour, not 30.
    for (let i = 0; i < 29; i++) expect(takeFactsSlot('h1')).toBe(true);
    expect(takeFactsSlot('h1')).toBe(false);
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
    expect(updates).toHaveLength(1);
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
    updateResult
      .mockReturnValueOnce(matchedNone)
      .mockReturnValueOnce(matched)
      .mockReturnValueOnce({ data: null, error: { message: 'down' } });
    const res = await POST(req({ mealId: ID }));
    expect(res.status).toBe(503);
    expect(updates.slice(1).map(factColumn)).not.toContain('steps');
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
    expect(updates).toHaveLength(1);
    expect(columns(updates[0])).toEqual(['facts_checked_at', 'method']);
    expect(updates[0].patch.method).toBe('slow_cooker');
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

  it('works out what to do ahead after writing steps, before answering', async () => {
    const res = await POST(req({ mealId: ID }));
    expect(res.status).toBe(200);
    expect(refreshPrep).toHaveBeenCalledTimes(1);
    expect(refreshPrep.mock.calls[0][1]).toBe(ID);
  });

  it('still answers when working out what to do ahead fails', async () => {
    refreshPrep.mockRejectedValue(new Error('boom'));
    const res = await POST(req({ mealId: ID }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ found: true });
  });

  it('does not work out what to do ahead when it wrote nothing', async () => {
    single.mockResolvedValue(row({ source_url: null }));
    await POST(req({ mealId: ID }));
    single.mockResolvedValue(row({ facts_checked_at: '2026-11-01T00:00:00Z' }));
    await POST(req({ mealId: ID }));
    expect(refreshPrep).not.toHaveBeenCalled();
  });
});
