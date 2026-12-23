import { beforeEach, describe, expect, it, vi } from 'vitest';
import { claimsFrom } from '../helpers/claims';
import { familyOfFive } from '@/lib/fixtures/household';
import type { Person } from '@/lib/domain/types';
import type { Lead } from '@/lib/recipes/search/spoonacular';

const getUser = vi.fn();
const getMyHousehold = vi.fn();
const listPeople = vi.fn();
const listMealsBySource = vi.fn();
const aiGate = vi.fn();
const recordUsage = vi.fn();
const popularMains = vi.fn();
const mainsUsing = vi.fn();
const fetchRecipePageAt = vi.fn();

vi.mock('@/lib/db/server', () => ({ createServerClient: async () => ({ auth: { getUser, getClaims: claimsFrom(getUser) } }) }));
vi.mock('@/lib/db/queries/household', () => ({
  getMyHousehold: (...a: unknown[]) => getMyHousehold(...a),
  listPeople: (...a: unknown[]) => listPeople(...a),
}));
vi.mock('@/lib/db/queries/meals', () => ({ listMealsBySource: (...a: unknown[]) => listMealsBySource(...a) }));
vi.mock('@/lib/ai/usage', async (orig) => ({
  ...(await orig<typeof import('@/lib/ai/usage')>()),
  aiGate: (...a: unknown[]) => aiGate(...a),
  recordUsage: (...a: unknown[]) => recordUsage(...a),
}));
vi.mock('@/lib/recipes/search/spoonacular', async (orig) => ({
  ...(await orig<typeof import('@/lib/recipes/search/spoonacular')>()),
  popularMains: (...a: unknown[]) => popularMains(...a),
  mainsUsing: (...a: unknown[]) => mainsUsing(...a),
}));
vi.mock('@/lib/recipes/import-url', async (orig) => ({
  ...(await orig<typeof import('@/lib/recipes/import-url')>()),
  fetchRecipePageAt: (...a: unknown[]) => fetchRecipePageAt(...a),
}));

import { maxDuration, POST } from '@/app/api/plan/new-recipes/route';
import { SourceLimitError } from '@/lib/recipes/search/provider';
import { weekOffset } from '@/lib/recipes/search/spoonacular';
import { weekStartFor } from '@/lib/domain/weeks';

const people: Person[] = familyOfFive.map((p) => (p.id === 'son' ? { ...p, allergies: ['tree nuts'] } : p));

const req = (body: unknown) =>
  new Request('http://x.test/api/plan/new-recipes', {
    method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' },
  });

const lead = (slug: string, ingredients = ['1 lb chicken thighs', '1 cup rice', '1 yellow onion']): Lead => ({
  title: `Lead ${slug}`, image: `https://img.spoonacular.com/recipes/${slug}-636x393.jpg`,
  url: `https://www.budgetbytes.com/${slug}`, ingredients,
});

const page = (ingredients: string[]) =>
  `<script type="application/ld+json">${JSON.stringify({
    '@type': 'Recipe', name: 'Own page', recipeIngredient: ingredients, recipeInstructions: ['Cook it.'], totalTime: 'PT30M',
    image: 'https://www.budgetbytes.com/x.jpg',
  })}</script>`;

/** popularMains as Spoonacular: one request counted, then these leads. */
const answers = (leads: Lead[]) =>
  popularMains.mockImplementation(async (o: { meter?: { spoonacularCalls: number } }) => {
    if (o.meter) o.meter.spoonacularCalls++;
    return leads;
  });

const spoonRecorded = () => recordUsage.mock.calls.filter((c) => c[2] === 'search' && c[3] === 'spoonacular').length;

beforeEach(() => {
  vi.clearAllMocks();
  popularMains.mockReset();
  mainsUsing.mockReset();
  fetchRecipePageAt.mockReset();
  delete process.env.RECIPE_SEARCH_FAKE;
  delete process.env.AI_FAKE;
  process.env.SPOONACULAR_API_KEY = 'test-key';
  getUser.mockResolvedValue({ data: { user: { id: 'u1' } } });
  getMyHousehold.mockResolvedValue({ id: 'h1', week_start: 'sun', time_zone: 'America/Los_Angeles' });
  listPeople.mockResolvedValue(people);
  listMealsBySource.mockResolvedValue([]);
  aiGate.mockResolvedValue('ok');
  answers([]);
});

describe('POST /api/plan/new-recipes', () => {
  it('allows 45 seconds', () => {
    expect(maxDuration).toBe(45);
  });

  it('401 without a user, before anything else', async () => {
    getUser.mockResolvedValue({ data: { user: null } });
    expect((await POST(req({ cuisines: [], want: 2 }))).status).toBe(401);
    expect(aiGate).not.toHaveBeenCalled();
    expect(popularMains).not.toHaveBeenCalled();
  });

  it.each([
    [{ cuisines: ['french'], want: 2 }],
    [{ cuisines: ['italian', 'mexican', 'indian', 'cajun'], want: 2 }],
    [{ cuisines: [], want: 8 }],
    [{ cuisines: [], want: 7, quick: 8 }],
    [{ cuisines: [], want: 1.5 }],
    [{ cuisines: [], want: 0 }],
    [{ cuisines: 'italian', want: 1 }],
    [{ want: 1 }],
    [null],
  ])('400 on a bad body %j, without taking the gate', async (body) => {
    const res = await POST(req(body));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'bad_request' });
    expect(aiGate).not.toHaveBeenCalled();
    expect(popularMains).not.toHaveBeenCalled();
  });

  it('no Spoonacular key: 200 with no options, without the gate or a search', async () => {
    delete process.env.SPOONACULAR_API_KEY;
    const res = await POST(req({ cuisines: ['italian'], want: 2 }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ options: [] });
    expect(aiGate).not.toHaveBeenCalled();
    expect(popularMains).not.toHaveBeenCalled();
    expect(recordUsage).not.toHaveBeenCalled();
  });

  it('under RECIPE_SEARCH_FAKE it searches with no key', async () => {
    delete process.env.SPOONACULAR_API_KEY;
    process.env.RECIPE_SEARCH_FAKE = '1';
    const res = await POST(req({ cuisines: [], want: 2 }));
    expect(res.status).toBe(200);
    expect(aiGate).toHaveBeenCalled();
    expect(popularMains).toHaveBeenCalledTimes(1);
  });

  it('takes the gate for its household with the search hold', async () => {
    await POST(req({ cuisines: [], want: 2 }));
    expect(aiGate).toHaveBeenCalledWith(expect.anything(), 'h1', 1);
  });

  it('402 at the cap without calling Spoonacular', async () => {
    aiGate.mockResolvedValue('cap');
    const res = await POST(req({ cuisines: ['italian'], want: 2 }));
    expect(res.status).toBe(402);
    expect(await res.json()).toEqual({ error: 'cap_reached' });
    expect(popularMains).not.toHaveBeenCalled();
    expect(recordUsage).not.toHaveBeenCalled();
  });

  it.each([['slow', 'slow_down'], ['busy', 'busy']])('429 %s without calling Spoonacular', async (why, error) => {
    aiGate.mockResolvedValue(why);
    const res = await POST(req({ cuisines: [], want: 1 }));
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error });
    expect(popularMains).not.toHaveBeenCalled();
  });

  it('429 source_limit when Spoonacular is out of points, and the request is still billed', async () => {
    popularMains.mockImplementation(async (o: { meter?: { spoonacularCalls: number } }) => {
      if (o.meter) o.meter.spoonacularCalls++;
      throw new SourceLimitError();
    });
    const res = await POST(req({ cuisines: [], want: 2 }));
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: 'source_limit' });
    expect(spoonRecorded()).toBe(1);
  });

  it('502 search_failed when the search throws, still billed, and the log carries only the message', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    popularMains.mockImplementation(async (o: { meter?: { spoonacularCalls: number } }) => {
      if (o.meter) o.meter.spoonacularCalls++;
      throw new Error('Spoonacular search failed: HTTP 500');
    });
    const res = await POST(req({ cuisines: [], want: 2 }));
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'search_failed' });
    expect(spoonRecorded()).toBe(1);
    const logged = JSON.stringify(log.mock.calls);
    expect(logged).toContain('HTTP 500');
    for (const p of people) expect(logged).not.toContain(p.name);
    expect(logged).not.toContain('tree nuts');
    log.mockRestore();
  });

  it('sends Spoonacular only the cuisines and this week’s offset', async () => {
    await POST(req({ cuisines: ['east_asian', 'italian'], want: 2 }));
    expect(popularMains).toHaveBeenCalledTimes(1);
    const arg = popularMains.mock.calls[0][0] as Record<string, unknown>;
    expect(Object.keys(arg).sort()).toEqual(['cuisines', 'meter', 'offset']);
    expect(arg.cuisines).toEqual(['east_asian', 'italian']);
    expect(arg.offset).toBe(weekOffset(weekStartFor(new Date(), 'sun', 'America/Los_Angeles')));
  });

  it('200 with options read from their own pages, without saved or allergen recipes; billed once', async () => {
    listMealsBySource.mockResolvedValue([{ id: 'm1', source_url: 'http://budgetbytes.com/saved/', times_planned: 2 }]);
    answers([
      lead('saved'),
      lead('nutty', ['1 lb cod', '1 cup sliced almonds', '1 lemon']),
      lead('pagenuts'),
      lead('good'),
      lead('good-too'),
    ]);
    fetchRecipePageAt.mockImplementation(async (url: string) => ({
      html: page(url.endsWith('pagenuts')
        ? ['1 lb chicken', '1/2 cup chopped walnuts', '1 onion']
        : ['1 lb chicken thighs', '1 cup long grain rice', '1 onion', 'SPOON-FREE page line']),
      finalUrl: url,
    }));
    const res = await POST(req({ cuisines: ['italian'], want: 1 }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { options: { source: string; url: string; title: string; likes: unknown; structured: unknown; ingredients: string[] }[] };
    expect(body.options.map((o) => o.title)).toEqual(['Lead good', 'Lead good-too']);
    expect(body.options.every((o) => o.source === 'sites' && o.likes === null && o.structured === null)).toBe(true);
    expect(body.options[0].ingredients).toContain('SPOON-FREE page line');
    expect(fetchRecipePageAt.mock.calls.map((c) => c[0])).not.toContain('https://www.budgetbytes.com/saved');
    expect(fetchRecipePageAt.mock.calls.map((c) => c[0])).not.toContain('https://www.budgetbytes.com/nutty');
    expect(listPeople).toHaveBeenCalledWith(expect.anything(), 'h1');
    expect(listMealsBySource).toHaveBeenCalledWith(expect.anything(), 'h1');
    expect(spoonRecorded()).toBe(1);
  });

  it('exclude: skips the phone’s found and spent recipes before reading any page', async () => {
    answers([lead('spent'), lead('held'), lead('fresh')]);
    fetchRecipePageAt.mockImplementation(async (url: string) => ({
      html: page(['1 lb chicken thighs', '1 cup long grain rice', '1 onion']),
      finalUrl: url,
    }));
    const res = await POST(req({
      cuisines: ['italian'], want: 1,
      exclude: ['https://budgetbytes.com/spent', 'http://www.budgetbytes.com/held/'],
    }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { options: { title: string }[] };
    expect(body.options.map((o) => o.title)).toEqual(['Lead fresh']);
    const read = fetchRecipePageAt.mock.calls.map((c) => c[0]);
    expect(read).not.toContain('https://www.budgetbytes.com/spent');
    expect(read).not.toContain('https://www.budgetbytes.com/held');
    // Spoonacular still gets only the cuisines and the offset.
    expect(Object.keys(popularMains.mock.calls[0][0] as object).sort()).toEqual(['cuisines', 'meter', 'offset']);
  });

  it('exclude: at most 50 plain strings; anything else is a 400 before any search', async () => {
    const tooMany = Array.from({ length: 51 }, (_, i) => `https://budgetbytes.com/${i}`);
    expect((await POST(req({ cuisines: [], want: 1, exclude: tooMany }))).status).toBe(400);
    expect((await POST(req({ cuisines: [], want: 1, exclude: [{ name: 'Mom' }] }))).status).toBe(400);
    expect((await POST(req({ cuisines: [], want: 1, exclude: 'https://budgetbytes.com/x' }))).status).toBe(400);
    expect(popularMains).not.toHaveBeenCalled();
    expect((await POST(req({ cuisines: [], want: 1, exclude: tooMany.slice(0, 50) }))).status).toBe(200);
  });

  it('a failed database read after the gate is a 502, billing nothing that was not sent', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    listMealsBySource.mockRejectedValue(new Error('db down'));
    const res = await POST(req({ cuisines: [], want: 2 }));
    expect(res.status).toBe(502);
    expect(popularMains).not.toHaveBeenCalled();
    expect(spoonRecorded()).toBe(0);
  });

  it('a failed bill does not change the answer', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    recordUsage.mockRejectedValue(new Error('insert failed'));
    answers([]);
    const res = await POST(req({ cuisines: [], want: 2 }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ options: [] });
  });
});

describe('POST /api/plan/new-recipes with foods', () => {
  const beans = (slug: string) => lead(slug, ['2 cans kidney beans', '1 cup rice', '1 onion']);
  const urls = async (res: Response) => ((await res.json()) as { options: { url: string }[] }).options.map((o) => o.url);

  beforeEach(() => fetchRecipePageAt.mockImplementation(async (url: string) => ({ html: page(['2 cans kidney beans', '1 cup rice', '1 onion']), finalUrl: url })));

  it('enough recipes use the foods: only those, in one search', async () => {
    mainsUsing.mockResolvedValue([lead('plain'), beans('a'), beans('b')]);
    const res = await POST(req({ cuisines: [], want: 1, foods: ['kidney beans'] }));
    expect(await urls(res)).toEqual(['https://www.budgetbytes.com/a', 'https://www.budgetbytes.com/b']);
    expect(mainsUsing.mock.calls[0][0]).toMatchObject({ foods: ['kidney beans'] });
    expect(popularMains).not.toHaveBeenCalled();
  });

  it('too few: popular ones follow', async () => {
    mainsUsing.mockResolvedValue([beans('a')]);
    answers([lead('pop')]);
    const res = await POST(req({ cuisines: [], want: 1, foods: ['kidney beans'] }));
    expect(await urls(res)).toEqual(['https://www.budgetbytes.com/a', 'https://www.budgetbytes.com/pop']);
  });

  it('a whole week takes turns between the foods and popular ones, so it is not all beans', async () => {
    mainsUsing.mockResolvedValue(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(beans));
    answers(['p1', 'p2', 'p3', 'p4'].map((s) => lead(s)));
    const res = await POST(req({ cuisines: [], want: 7, foods: ['kidney beans'] }));
    expect((await urls(res)).map((u) => u.split('/').pop())).toEqual(['a', 'p1', 'b', 'p2', 'c', 'p3', 'd', 'p4']);
  });

  it('quick nights: leads that look quick are read first, with one to spare', async () => {
    answers([lead('slow1'), lead('slow2'), { ...lead('fast1'), minutes: 20 }, { ...lead('fast2'), minutes: 30 }, { ...lead('fast3'), minutes: 10 }]);
    const res = await POST(req({ cuisines: [], want: 2, quick: 1 }));
    expect((await urls(res)).map((u) => u.split('/').pop())).toEqual(['fast1', 'fast2', 'slow1']);
  });

  it('refuses more than three foods', async () => {
    expect((await POST(req({ cuisines: [], want: 1, foods: ['a', 'b', 'c', 'd'] }))).status).toBe(400);
  });

  it('without foods, searches as before', async () => {
    await POST(req({ cuisines: [], want: 1 }));
    expect(mainsUsing).not.toHaveBeenCalled();
    expect(popularMains).toHaveBeenCalledOnce();
  });
});
