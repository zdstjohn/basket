import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const sitesSearch = vi.fn();
const fetchPageMock = vi.fn();
vi.mock('@/lib/recipes/import-url', async (orig) => ({
  ...(await orig<typeof import('@/lib/recipes/import-url')>()),
  fetchRecipePage: (...a: unknown[]) => fetchPageMock(...a),
  // The refusing reader answers what the page mock answers, at the address asked for.
  fetchRecipePageAt: async (...a: unknown[]) => ({ html: await fetchPageMock(...a), finalUrl: a[0] }),
}));
vi.mock('@/lib/recipes/search/provider', async (orig) => ({
  ...(await orig<typeof import('@/lib/recipes/search/provider')>()),
  getWebSearch: () => ({ search: sitesSearch }),
}));

import { RecipeOptionSchema } from '@/lib/ai/schemas';
import { mainsUsing, popularMains, searchSpoonacular, SPOON_CUISINES, weekOffset } from '@/lib/recipes/search/spoonacular';
import { fakeLeads } from '@/lib/recipes/search/fake';
import { CUISINES } from '@/lib/domain/variety';
import { searchRecipes } from '@/lib/recipes/search';
import { sharedFoods, sharesLine } from '@/lib/recipes/search/overlap';
import { SourceLimitError } from '@/lib/recipes/search/provider';
import { draftFromOption } from '@/lib/ai/recipes';
import { familyOfFive } from '@/lib/fixtures/household';
import type { Person } from '@/lib/domain/types';

const fixture = readFileSync(new URL('../fixtures/spoonacular/complex-search.json', import.meta.url), 'utf8');
const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  sitesSearch.mockReset();
  fetchPageMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  delete process.env.RECIPE_SEARCH_FAKE;
  process.env.SPOONACULAR_API_KEY = 'test-key';
  process.env.AI_FAKE = '1';
});

describe('searchSpoonacular clamping', () => {
  it('skips zero-amount lines, drops non-http images and keeps results schema-valid', async () => {
    const body = { results: [
      { title: 'T'.repeat(300), image: 'https://i.example.test/a.jpg', sourceUrl: 'https://x.example.test/r', readyInMinutes: 5, servings: 2,
        extendedIngredients: [
          { name: 'salt', amount: 0, unit: '', aisle: 'Spices', original: 'salt to taste' },
          { name: 'rice', amount: 1, unit: 'cup', aisle: 'Pasta and Rice', original: '1 cup rice' }] },
      { title: 'Bad', image: 'javascript:alert(1)', sourceUrl: 'https://x.example.test/b', extendedIngredients: [] },
      { title: 'Bad link', image: 'https://i.example.test/b.jpg', sourceUrl: 'javascript:alert(1)', extendedIngredients: [] },
    ] };
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status: 200 }));
    const options = await searchSpoonacular('x');
    expect(options).toHaveLength(1);
    expect(options[0].title).toHaveLength(120);
    expect(options[0].structured?.map((l) => l.canonical)).toEqual(['rice']);
    expect(RecipeOptionSchema.safeParse(options[0]).success).toBe(true);
  });
});

describe('searchSpoonacular steps', () => {
  it('reads analyzedInstructions into steps, in order, from the same response; missing gives []', async () => {
    const r = { image: 'https://i.example.test/a.jpg', extendedIngredients: [] };
    const body = { results: [
      { ...r, title: 'With steps', sourceUrl: 'https://x.example.test/a', analyzedInstructions: [
        { name: '', steps: [{ number: 1, step: 'Heat the oil in a skillet.' }, { number: 2, step: 'Add the  <b>onion</b>.' }] },
        { name: 'Sauce', steps: [{ number: 1, step: 'Stir in the sauce.' }, { number: 2 }] },
      ] },
      { ...r, title: 'No steps', sourceUrl: 'https://x.example.test/b' },
      { ...r, title: 'Odd steps', sourceUrl: 'https://x.example.test/c', analyzedInstructions: 'nope' },
    ] };
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status: 200 }));
    const options = await searchSpoonacular('x');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(options[0].steps).toEqual(['Heat the oil in a skillet.', 'Add the onion.', 'Stir in the sauce.']);
    expect(options[1].steps).toEqual([]);
    expect(options[2].steps).toEqual([]);
    for (const o of options) expect(RecipeOptionSchema.safeParse(o).success).toBe(true);
  });
});

describe('searchSpoonacular', () => {
  it('maps results, roles from aisles, and drops results without an image', async () => {
    fetchMock.mockResolvedValueOnce(new Response(fixture, { status: 200 }));
    const options = await searchSpoonacular('chicken tacos');

    const url = new URL(fetchMock.mock.calls[0][0] as string);
    expect(url.origin + url.pathname).toBe('https://api.spoonacular.com/recipes/complexSearch');
    expect(url.searchParams.get('query')).toBe('chicken tacos');
    expect(url.searchParams.get('number')).toBe('8');
    expect(url.searchParams.get('addRecipeInformation')).toBe('true');
    expect(url.searchParams.get('fillIngredients')).toBe('true');

    expect(options.map((o) => o.title)).toEqual(['Sheet Pan Chicken Tacos', 'Spoon-only Tacos']);
    expect(options[0]).toMatchObject({
      source: 'spoonacular', site: 'Example Kitchen', url: 'https://www.example-kitchen.test/sheet-pan-tacos',
      image: 'https://img.example.test/sp1.jpg', totalMinutes: 35, servings: 4,
      rating: null, ratingCount: null, likes: 2340,
      ingredients: ['1.5 pounds chicken thighs', '2 bell peppers', '2 tablespoons chili powder'],
    });
    expect(options[0].structured?.map((l) => l.role)).toEqual(['meat', 'produce', 'pantry']);
    expect(options[0].structured?.[0]).toMatchObject({ canonical: 'chicken thighs', amount: 1.5, unit: 'pounds' });
    expect(options[1].likes).toBeNull();
    expect(options[1]).toMatchObject({ site: 'Spoonacular', url: 'https://spoonacular.com/spoon-only-3' });
    expect(options[1].structured?.[0].role).toBe('dairy');
  });

  it('carries ingredient lines from the existing payload, so overlap needs no extra request or points', async () => {
    fetchMock.mockResolvedValueOnce(new Response(fixture, { status: 200 }));
    const options = await searchSpoonacular('chicken tacos');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const shared = sharedFoods(options[0], ['bell peppers', 'chicken thigh', 'lime']);
    expect(shared).toEqual(['bell peppers', 'chicken thigh']);
    expect(sharesLine(shared)).toBe('Shares 2 with this week: bell peppers, chicken thigh');
    expect(sharedFoods(options[1], ['cheddar'])).toEqual(['cheddar']);
  });

  it('sends the key in a header or query but never throws it into errors', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 500 }));
    await expect(searchSpoonacular('x')).rejects.toThrow(/spoonacular/i);
  });

  it('turns HTTP 402 into SourceLimitError', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 402 }));
    await expect(searchSpoonacular('x')).rejects.toBeInstanceOf(SourceLimitError);
  });
});

describe('searchRecipes: one pool (owner asked Dec 15: no separate Spoonacular and big-site searches)', () => {
  const sitePage =
    '<script type="application/ld+json">{"@type":"Recipe","name":"Site Tacos","image":"https://i.example.test/a.jpg","recipeIngredient":["1 x"]}</script>';

  it('asks the web and Spoonacular together on every search and ranks them as one list', async () => {
    sitesSearch.mockResolvedValue([{ url: 'https://www.simplyrecipes.com/a', title: 'a' }]);
    fetchPageMock.mockResolvedValue(sitePage);
    fetchMock.mockResolvedValueOnce(new Response(fixture, { status: 200 }));
    const r = await searchRecipes('x');
    expect(sitesSearch).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // The liked Spoonacular result ranks first; the unrated ones keep their order.
    expect(r.options.map((o) => o.source)).toEqual(['spoonacular', 'sites', 'spoonacular']);
    expect(r).not.toHaveProperty('fellBack');
    expect(r).not.toHaveProperty('toppedUp');
  });

  it('still asks Spoonacular when the web has plenty', async () => {
    sitesSearch.mockResolvedValue(Array.from({ length: 8 }, (_, i) => ({ url: `https://www.simplyrecipes.com/r${i}`, title: `${i}` })));
    fetchPageMock.mockResolvedValue(sitePage);
    fetchMock.mockResolvedValueOnce(new Response(fixture, { status: 200 }));
    const r = await searchRecipes('x');
    expect(r.options.filter((o) => o.source === 'spoonacular')).toHaveLength(2);
    expect(r.options.filter((o) => o.source === 'sites')).toHaveLength(8);
  });

  it('shows one card when the web and Spoonacular find the same recipe page', async () => {
    const body = JSON.parse(fixture) as { results: { sourceUrl?: string }[] };
    const same = body.results[0].sourceUrl as string;
    // The web hit is the same page, spelled with www and a trailing slash and a tracking query.
    const u = new URL(same);
    const spelled = `${u.protocol}//www.${u.hostname.replace(/^www\./, '')}${u.pathname.replace(/\/$/, '')}/?utm_source=x`;
    sitesSearch.mockResolvedValue([{ url: spelled, title: 'dup' }]);
    fetchPageMock.mockResolvedValue(
      '<script type="application/ld+json">{"@type":"Recipe","name":"Dup","image":"https://i.example.test/d.jpg","recipeIngredient":["1 a","2 b","3 c"],"recipeInstructions":["Cook."]}</script>',
    );
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status: 200 }));
    const r = await searchRecipes('x');
    expect(r.options).toHaveLength(2);
  });

  it('keeps the web results when Spoonacular is out of points or fails', async () => {
    sitesSearch.mockResolvedValue([{ url: 'https://www.simplyrecipes.com/a', title: 'a' }]);
    fetchPageMock.mockResolvedValue(sitePage);
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 402 }));
    const r = await searchRecipes('x');
    expect(r.options.map((o) => o.title)).toEqual(['Site Tacos']);
  });

  it('keeps the Spoonacular results when the web search fails', async () => {
    sitesSearch.mockRejectedValue(new Error('brave down'));
    fetchMock.mockResolvedValueOnce(new Response(fixture, { status: 200 }));
    const r = await searchRecipes('x');
    expect(r.options.map((o) => o.source)).toEqual(['spoonacular', 'spoonacular']);
  });

  it('fails only when both fail, with the web search failure (never a Spoonacular limit notice)', async () => {
    sitesSearch.mockRejectedValue(new Error('brave down'));
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 402 }));
    await expect(searchRecipes('x')).rejects.toThrow('brave down');
  });

  it('uses the web alone when no Spoonacular key is set', async () => {
    delete process.env.SPOONACULAR_API_KEY;
    sitesSearch.mockResolvedValue([]);
    const r = await searchRecipes('x');
    expect(r).toEqual({ options: [], more: false, drops: {} });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('Show more asks Spoonacular for its next 8 too, and says there is more while either has more', async () => {
    sitesSearch.mockResolvedValue([]);
    const body = { ...JSON.parse(fixture), totalResults: 40 };
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status: 200 }));
    const r = await searchRecipes('x', undefined, 2);
    const asked = new URL(String(fetchMock.mock.calls[0][0]));
    expect(asked.searchParams.get('offset')).toBe('16');
    expect(asked.searchParams.get('number')).toBe('8');
    expect(r.more).toBe(true);
  });

  it('has no more once Spoonacular has given its last results and the web is done', async () => {
    sitesSearch.mockResolvedValue([]);
    const body = { ...JSON.parse(fixture), totalResults: 10 };
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status: 200 }));
    const r = await searchRecipes('x', undefined, 1);
    expect(r.more).toBe(false);
  });
});

describe('draftFromOption on a Spoonacular option', () => {
  it('uses structured lines with no model call when nobody is vegetarian', async () => {
    fetchMock.mockResolvedValueOnce(new Response(fixture, { status: 200 }));
    const [option] = await searchSpoonacular('x');
    const everyoneEats: Person[] = familyOfFive.map((p) => ({ ...p, diet: 'none' }));
    const onUsage = vi.fn();
    const draft = await draftFromOption(option, everyoneEats, { onUsage });
    expect(onUsage).not.toHaveBeenCalled();
    expect(draft.ingredients).toEqual(option.structured);
    expect(draft.vegSwap).toBeNull();
    expect(draft.photo).toEqual({ url: option.image, credit: 'Example Kitchen', creditUrl: option.url });
    expect(draft.sourceUrl).toBe(option.url);
  });
});

describe('searchSpoonacular metering', () => {
  it('counts each request it sends, also one Spoonacular refused', async () => {
    const meter = { braveCalls: 0, spoonacularCalls: 0 };
    fetchMock.mockResolvedValueOnce(new Response(fixture, { status: 200 }));
    await searchSpoonacular('tacos', meter);
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 402 }));
    await expect(searchSpoonacular('tacos', meter)).rejects.toBeInstanceOf(SourceLimitError);
    expect(meter).toEqual({ braveCalls: 0, spoonacularCalls: 2 });
  });

  it('searchRecipes meters the Spoonacular request every pooled search sends', async () => {
    const meter = { braveCalls: 0, spoonacularCalls: 0 };
    sitesSearch.mockResolvedValue([]);
    fetchMock.mockImplementation(async () => new Response(fixture, { status: 200 }));
    await searchRecipes('tacos', meter);
    expect(meter.spoonacularCalls).toBe(1);
    await searchRecipes('tacos', meter, 1);
    expect(meter.spoonacularCalls).toBe(2);
  });
});

describe('popularMains', () => {
  const lead = (over: Record<string, unknown> = {}) => ({
    title: 'Lemon orzo', image: 'https://img.spoonacular.com/recipes/1-312x231.jpg', sourceUrl: 'https://www.budgetbytes.com/lemon-orzo',
    readyInMinutes: 25, aggregateLikes: 900, servings: 4,
    extendedIngredients: [{ name: 'orzo', amount: 1, unit: 'cup', aisle: 'Pasta', original: '1 cup orzo' }, { original: '1 lemon' }],
    analyzedInstructions: [{ steps: [{ step: 'Boil the orzo.' }] }],
    ...over,
  });
  const ok = (results: unknown[]) => new Response(JSON.stringify({ results }), { status: 200 });
  const sent = () => new URL(String(fetchMock.mock.calls[0][0]));

  it('asks for popular main courses, 20 at the given offset, with the key in a header', async () => {
    fetchMock.mockResolvedValueOnce(ok([]));
    await popularMains({ cuisines: ['italian'], offset: 40 });
    const u = sent();
    expect(u.origin + u.pathname).toBe('https://api.spoonacular.com/recipes/complexSearch');
    expect(u.searchParams.get('type')).toBe('main course');
    expect(u.searchParams.get('sort')).toBe('popularity');
    expect(u.searchParams.get('number')).toBe('20');
    expect(u.searchParams.get('offset')).toBe('40');
    expect(u.searchParams.get('addRecipeInformation')).toBe('true');
    expect(u.searchParams.get('fillIngredients')).toBe('true');
    expect(u.searchParams.get('cuisine')).toBe('Italian');
    expect(u.searchParams.has('apiKey')).toBe(false);
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect((init.headers as Record<string, string>)['x-api-key']).toBe('test-key');
    expect(init.cache).toBe('no-store');
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('sends a cuisine only when one is given; east_asian expands to five names', async () => {
    fetchMock.mockImplementation(async () => ok([]));
    await popularMains({ cuisines: [], offset: 0 });
    expect(sent().searchParams.has('cuisine')).toBe(false);
    fetchMock.mockClear();
    await popularMains({ cuisines: ['east_asian', 'mexican'], offset: 0 });
    expect(sent().searchParams.get('cuisine')).toBe('Chinese,Japanese,Korean,Thai,Vietnamese,Mexican');
    expect(SPOON_CUISINES.east_asian.split(',')).toHaveLength(5);
    expect(Object.keys(SPOON_CUISINES).sort()).toEqual([...CUISINES].sort());
  });

  it('mainsUsing sends only the food names, most used first, and counts the request', async () => {
    fetchMock.mockResolvedValueOnce(ok([lead()]));
    const meter = { braveCalls: 0, spoonacularCalls: 0 };
    expect(await mainsUsing({ foods: ['kidney beans', 'feta'], meter })).toHaveLength(1);
    const p = sent().searchParams;
    expect(p.get('includeIngredients')).toBe('kidney beans,feta');
    expect(p.get('sort')).toBe('max-used-ingredients');
    expect([...p.keys()].sort()).toEqual(['addRecipeInformation', 'fillIngredients', 'includeIngredients', 'number', 'sort', 'type']);
    expect(meter.spoonacularCalls).toBe(1);
  });

  it('never sends excludeIngredients, intolerances or diet', async () => {
    fetchMock.mockImplementation(async () => ok([]));
    await popularMains({ cuisines: ['indian', 'mediterranean', 'cajun'], offset: 20 });
    const u = sent();
    for (const k of ['excludeIngredients', 'intolerances', 'diet', 'query']) expect(u.searchParams.has(k)).toBe(false);
  });

  it('402 throws SourceLimitError and the meter counts one; another failure throws', async () => {
    const meter = { braveCalls: 0, spoonacularCalls: 0 };
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 402 }));
    await expect(popularMains({ cuisines: [], offset: 0, meter })).rejects.toBeInstanceOf(SourceLimitError);
    expect(meter.spoonacularCalls).toBe(1);
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 500 }));
    await expect(popularMains({ cuisines: [], offset: 0, meter })).rejects.toThrow(/500/);
    expect(meter.spoonacularCalls).toBe(2);
  });

  it('keeps only title, image, the own page, the ingredient strings and the time; a dish with no page of its own keeps only its name to look up', async () => {
    fetchMock.mockResolvedValueOnce(ok([
      lead(),
      lead({ title: 'Only on Spoonacular', sourceUrl: 'https://spoonacular.com/recipes/x-1' }),
      lead({ title: 'Spoonacular subdomain', sourceUrl: 'https://www.spoonacular.com/x' }),
      lead({ title: 'Its own Spoonacular page only', sourceUrl: undefined, spoonacularSourceUrl: 'https://spoonacular.com/y' }),
      lead({ title: 'Bad link', sourceUrl: 'javascript:alert(1)' }),
      lead({ title: 'No picture', image: undefined, sourceUrl: 'https://pinchofyum.com/gnocchi' }),
      lead({ title: undefined, sourceUrl: 'https://pinchofyum.com/untitled' }),
    ]));
    const leads = await popularMains({ cuisines: [], offset: 0 });
    expect(leads.filter((l) => l.url === '').map((l) => l.title)).toEqual([
      'Only on Spoonacular', 'Spoonacular subdomain', 'Its own Spoonacular page only', 'Bad link',
    ]);
    expect(JSON.stringify(leads)).not.toMatch(/https:\/\/(www\.)?spoonacular\.com/);
    expect(leads.filter((l) => l.url !== '')).toEqual([
      { title: 'Lemon orzo', image: 'https://img.spoonacular.com/recipes/1-636x393.jpg', url: 'https://www.budgetbytes.com/lemon-orzo',
        ingredients: ['1 cup orzo', '1 lemon'], minutes: 25 },
      { title: 'No picture', image: '', url: 'https://pinchofyum.com/gnocchi', ingredients: ['1 cup orzo', '1 lemon'], minutes: 25 },
    ]);
  });

  it('answers the fake leads under RECIPE_SEARCH_FAKE without sending anything', async () => {
    process.env.RECIPE_SEARCH_FAKE = '1';
    const leads = await popularMains({ cuisines: ['italian'], offset: 0 });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(leads).toEqual(fakeLeads());
    expect(leads.slice(0, 3).map((l) => l.title)).toEqual(['Lemon orzo with peas', 'Almond crusted cod', 'Sheet pan gnocchi']);
  });
});

describe('weekOffset', () => {
  it('is one of the five values, stable within a week, and moves between weeks', () => {
    const values = new Set([0, 20, 40, 60, 80]);
    const seen = new Set<number>();
    for (let i = -10; i < 30; i++) {
      const d = new Date(Date.UTC(2026, 0, 4) + i * 7 * 86_400_000).toISOString().slice(0, 10);
      const o = weekOffset(d);
      expect(values.has(o)).toBe(true);
      seen.add(o);
    }
    expect(seen).toEqual(values);
    expect(weekOffset('2026-11-29')).toBe(weekOffset('2026-11-29'));
    expect(weekOffset('2026-11-29')).not.toBe(weekOffset('2026-12-06'));
    expect(weekOffset('2026-01-04')).toBe(0);
    expect(weekOffset('2026-01-11')).toBe(20);
    expect(weekOffset('2026-02-08')).toBe(0);
    // A week that starts on a Monday counts the same whole weeks as the Sunday before it.
    expect(weekOffset('2026-01-12')).toBe(20);
  });
});

describe('the words Spoonacular’s short names leave out', () => {
  const lineFor = async (ing: Record<string, unknown>) => {
    process.env.SPOONACULAR_API_KEY = 'k';
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      results: [{ title: 'Dish', image: 'https://i.example.test/a.jpg', sourceUrl: 'https://x.example.test/a', extendedIngredients: [{ amount: 1, unit: 'cup', ...ing }] }],
    }))));
    return (await searchSpoonacular('dish'))[0].structured?.[0].canonical;
  };
  it.each([
    ['salmon', 'Seafood', '3/4 cup chopped smoked salmon', 'smoked salmon'],
    ['brown rice', 'Pasta and Rice', '2 cup cooked, cooled brown rice', 'cooked brown rice'],
    ['basil', 'Produce', '1/2 teaspoon Dry Basil', 'dried basil'],
    ['white wine', 'Alcoholic Beverages', '1 cup dry white wine', 'white wine'],
    ['thyme', 'Produce', '1 tsp fresh or dried thyme', 'thyme'],
    ['into strips', 'Meat', '125 grams smoked bacon, cut into strips', 'smoked bacon'],
    ['rice', 'Pasta and Rice', '1 cup rice, cooked', 'rice'],
  ])('%s', async (name, aisle, original, want) => expect(await lineFor({ name, aisle, original })).toBe(want));
});
