import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const search = vi.fn();
const fetchPage = vi.fn();
vi.mock('@/lib/recipes/search/provider', async (orig) => ({
  ...(await orig<typeof import('@/lib/recipes/search/provider')>()),
  getWebSearch: () => ({ search }),
}));
vi.mock('@/lib/recipes/import-url', async (orig) => ({
  ...(await orig<typeof import('@/lib/recipes/import-url')>()),
  fetchRecipePage: (...a: unknown[]) => fetchPage(...a),
  // The refusing reader answers what the page mock answers, at the address asked for.
  fetchRecipePageAt: async (...a: unknown[]) => ({ html: await fetchPage(...a), finalUrl: a[0] }),
}));

import { searchSites } from '@/lib/recipes/search';
import { RecipeOptionSchema } from '@/lib/ai/schemas';
import { RECIPE_SITES } from '@/lib/recipes/sites';
import { clampOption } from '@/lib/recipes/search/clamp';
import type { RecipeOption } from '@/lib/recipes/search/provider';

const page = (name: string, image: string | null = `https://img.example.test/${name}.jpg`) =>
  `<script type="application/ld+json">${JSON.stringify({
    '@type': 'Recipe',
    name,
    ...(image ? { image } : {}),
    recipeIngredient: ['1 thing'],
  })}</script>`;

describe('RECIPE_SITES', () => {
  it('lists about 40 trusted sites, each once, lower-case bare domains', () => {
    expect(RECIPE_SITES.length).toBeGreaterThanOrEqual(38);
    expect(new Set(RECIPE_SITES.map((s) => s.domain)).size).toBe(RECIPE_SITES.length);
    for (const s of RECIPE_SITES) expect(s.domain).toMatch(/^[a-z0-9.-]+\.[a-z]+$/);
    for (const d of ['recipetineats.com', 'skinnytaste.com', 'minimalistbaker.com', 'natashaskitchen.com', 'damndelicious.net', 'thewoksoflife.com', 'spendwithpennies.com'])
      expect(RECIPE_SITES.some((s) => s.domain === d)).toBe(true);
    expect(RECIPE_SITES[0]).toEqual({ domain: 'allrecipes.com', name: 'Allrecipes' });
    expect(RECIPE_SITES.find((s) => s.domain === 'bonappetit.com')?.name).toBe('Bon Appétit');
  });
});

describe('searchSites', () => {
  beforeEach(() => {
    search.mockReset();
    fetchPage.mockReset();
    delete process.env.RECIPE_SEARCH_FAKE;
  });

  it('fetches trusted hosts first, maps site names, keeps provider order, shows up to 12', async () => {
    const hosts = [
      'www.simplyrecipes.com', 'blog.random.test', 'm.halfbakedharvest.com', 'notallrecipes.com',
      'www.recipetineats.com', 'budgetbytes.com', 'www.delish.com', 'www.tasteofhome.com',
      'www.skinnytaste.com', 'www.epicurious.com', 'www.thekitchn.com', 'www.food.com',
    ];
    search.mockResolvedValue(hosts.map((h, i) => ({ url: `https://${h}/r${i}`, title: `T${i}` })));
    fetchPage.mockImplementation(async (url: string) => page(`R-${new URL(url).host}`));

    const options = await searchSites('chicken tacos');
    expect(search).toHaveBeenCalledWith('chicken tacos recipe', 20, undefined, 0);
    const fetched = fetchPage.mock.calls.map((c) => new URL(c[0] as string).host);
    expect(fetched.length).toBeLessThanOrEqual(20);
    // The ten trusted pages are read before the two open-web ones.
    expect(fetched.slice(0, 10).every((h) => h !== 'blog.random.test' && h !== 'notallrecipes.com')).toBe(true);
    expect(fetchPage.mock.calls[0][1]).toMatchObject({ timeoutMs: 6000 });
    expect(options).toHaveLength(10);
    expect(options.map((o) => o.site)).toEqual([
      'Simply Recipes', 'Half Baked Harvest', 'RecipeTin Eats', 'Budget Bytes',
      'Delish', 'Taste of Home', 'Skinnytaste', 'Epicurious', 'The Kitchn', 'Food.com',
    ]);
    expect(options[0]).toMatchObject({
      source: 'sites', url: 'https://www.simplyrecipes.com/r0', title: 'R-www.simplyrecipes.com',
      image: 'https://img.example.test/R-www.simplyrecipes.com.jpg', structured: null,
      ingredients: ['1 thing'],
    });
  });

  it('skips sites that always refuse servers, and reads the next pages instead (Dec 17 logs)', async () => {
    search.mockResolvedValue([
      { url: 'https://www.allrecipes.com/a', title: 'a' },
      { url: 'https://www.foodnetwork.com/b', title: 'b' },
      { url: 'https://www.foodandwine.com/c', title: 'c' },
      { url: 'https://www.budgetbytes.com/d', title: 'd' },
    ]);
    fetchPage.mockImplementation(async (url: string) => page(`ok-${new URL(url).host}`));
    const report = { more: false, drops: {} as Record<string, number> };
    const options = await searchSites('x', undefined, 0, report);
    expect(fetchPage.mock.calls.map((c) => new URL(c[0] as string).host)).toEqual(['www.budgetbytes.com']);
    expect(options.map((o) => o.site)).toEqual(['Budget Bytes']);
    expect(report.drops).toEqual({
      'allrecipes.com: skipped (blocks servers)': 1,
      'foodnetwork.com: skipped (blocks servers)': 1,
      'foodandwine.com: skipped (blocks servers)': 1,
    });
  });

  it('a skipped site does not take a page-read slot', async () => {
    const blocked = Array.from({ length: 20 }, (_, i) => ({ url: `https://www.allrecipes.com/r${i}`, title: `A${i}` }));
    search.mockResolvedValue([...blocked, { url: 'https://www.budgetbytes.com/z', title: 'z' }]);
    fetchPage.mockImplementation(async (url: string) => page(`ok-${url}`));
    const options = await searchSites('x');
    expect(options).toHaveLength(1);
  });

  it('drops pages without a Recipe or image, and skips ones that fail or time out', async () => {
    search.mockResolvedValue([
      { url: 'https://simplyrecipes.com/a', title: 'a' },
      { url: 'https://halfbakedharvest.com/b', title: 'b' },
      { url: 'https://delish.com/c', title: 'c' },
      { url: 'https://skinnytaste.com/d', title: 'd' },
      { url: 'https://thekitchn.com/e', title: 'e' },
    ]);
    fetchPage.mockImplementation(async (url: string) => {
      const h = new URL(url).host;
      if (h === 'simplyrecipes.com') return '<html>no recipe</html>';
      if (h === 'halfbakedharvest.com') return page('NoImg', null);
      if (h === 'delish.com') throw new Error('timeout');
      return page(`ok-${h}`);
    });
    const options = await searchSites('x');
    expect(options.map((o) => o.title)).toEqual(['ok-skinnytaste.com', 'ok-thekitchn.com']);
  });

  const trustedHits = (n: number, from = 0) =>
    Array.from({ length: n }, (_, i) => ({ url: `https://www.simplyrecipes.com/r${from + i}`, title: `T${from + i}` }));

  it('stops waiting for slow pages after 2.5 s once it has a card, and counts them (Dec 18 speed pass)', async () => {
    vi.useFakeTimers();
    try {
      search.mockResolvedValue([
        { url: 'https://www.simplyrecipes.com/fast', title: 'Fast' },
        { url: 'https://budgetbytes.com/slow', title: 'Slow' },
      ]);
      fetchPage.mockImplementation((url: string) =>
        url.includes('slow') ? new Promise((r) => setTimeout(() => r(page('Slow')), 5000)) : Promise.resolve(page('Fast')),
      );
      const report = { more: false, drops: {} as Record<string, number> };
      let done = false;
      const p = searchSites('tacos', undefined, 0, report).then((o) => ((done = true), o));
      await vi.advanceTimersByTimeAsync(2499);
      expect(done).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      const options = await p;
      expect(options.map((o) => o.title)).toEqual(['Fast']);
      expect(report.drops).toEqual({ 'budgetbytes.com: not waited for': 1 });
      await vi.advanceTimersByTimeAsync(3000); // the slow page finishing later changes nothing
      expect(options).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('returns at once when 12 cards are in, without waiting for slower pages', async () => {
    vi.useFakeTimers();
    try {
      const hits = Array.from({ length: 14 }, (_, i) => ({ url: `https://www.simplyrecipes.com/r${i}`, title: `T${i}` }));
      search.mockResolvedValue(hits);
      fetchPage.mockImplementation((url: string) => {
        const n = Number(url.split('/r')[1]);
        return n < 12 ? Promise.resolve(page(`R${n}`)) : new Promise((r) => setTimeout(() => r(page('late')), 5000));
      });
      let done = false;
      const p = searchSites('tacos').then((o) => ((done = true), o));
      await vi.advanceTimersByTimeAsync(0);
      expect(done).toBe(true);
      expect(await p).toHaveLength(12);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reads up to 20 pages and shows up to 12', async () => {
    search.mockResolvedValue(trustedHits(20));
    fetchPage.mockImplementation(async (url: string) => page(`R ${url}`));
    const options = await searchSites('curry');
    expect(fetchPage).toHaveBeenCalledTimes(20);
    expect(options).toHaveLength(12);
  });

  it('searches a second page of results when fewer than 6 recipes came through', async () => {
    search.mockResolvedValueOnce(trustedHits(20)).mockResolvedValueOnce(trustedHits(20, 20));
    fetchPage.mockImplementation(async (url: string) => {
      const n = Number(url.match(/r(\d+)$/)?.[1]);
      if (n < 20 && n % 5 !== 0) throw new Error('blocked');
      return page(`R ${n}`);
    });
    const report = { more: false, drops: {} as Record<string, number> };
    const options = await searchSites('curry', undefined, 0, report);
    expect(search).toHaveBeenNthCalledWith(2, 'curry recipe', 20, undefined, 1);
    expect(options.length).toBeGreaterThanOrEqual(6);
    expect(new Set(options.map((o) => o.url)).size).toBe(options.length);
    expect(report.drops['simplyrecipes.com: unreadable']).toBe(16);
    expect(report.more).toBe(true);
  });

  it('does not search again when 6 or more came through', async () => {
    search.mockResolvedValue(trustedHits(8));
    fetchPage.mockImplementation(async (url: string) => page(`R ${url}`));
    await searchSites('curry');
    expect(search).toHaveBeenCalledTimes(1);
  });

  it('Show more asks for the next pages of results', async () => {
    search.mockResolvedValue(trustedHits(20, 40));
    fetchPage.mockImplementation(async (url: string) => page(`R ${url}`));
    const report = { more: false, drops: {} as Record<string, number> };
    const options = await searchSites('curry', undefined, 1, report);
    expect(search).toHaveBeenCalledWith('curry recipe', 20, undefined, 2);
    expect(options).toHaveLength(12);
    expect(report.more).toBe(true);
  });

  it('says there is no more when the search came back short', async () => {
    search.mockResolvedValue(trustedHits(9));
    fetchPage.mockImplementation(async (url: string) => page(`R ${url}`));
    const report = { more: true, drops: {} as Record<string, number> };
    await searchSites('curry', undefined, 0, report);
    expect(report.more).toBe(false);
  });

  it('counts why pages were dropped, by site and reason (no other detail)', async () => {
    search.mockResolvedValue([
      { url: 'https://www.simplyrecipes.com/a', title: 'a' },
      { url: 'https://www.simplyrecipes.com/b', title: 'b' },
      { url: 'https://open.test/c', title: 'c' },
    ]);
    fetchPage.mockImplementation(async (url: string) =>
      url.endsWith('/a') ? Promise.reject(new Error('blocked')) : url.endsWith('/b') ? '<html>no card</html>' : page('Thin'),
    );
    const report = { more: false, drops: {} as Record<string, number> };
    await searchSites('x', undefined, 0, report);
    expect(report.drops).toEqual({ 'simplyrecipes.com: unreadable': 1, 'simplyrecipes.com: no recipe card (no data)': 1, 'open.test: too thin': 1 });
  });

  it('says why a page was unreadable: its HTTP status, too large or too slow (audit, Dec 15)', async () => {
    const { ImportError } = await import('@/lib/recipes/import-url');
    search.mockResolvedValue([
      { url: 'https://www.simplyrecipes.com/a', title: 'a' },
      { url: 'https://www.epicurious.com/b', title: 'b' },
      { url: 'https://www.delish.com/c', title: 'c' },
    ]);
    fetchPage.mockImplementation(async (url: string) => {
      if (url.endsWith('/a')) throw new ImportError('fetch_failed', 'http 403', 403);
      if (url.endsWith('/b')) throw new ImportError('too_large');
      throw new ImportError('timeout');
    });
    const report = { more: false, drops: {} as Record<string, number> };
    await searchSites('x', undefined, 0, report);
    expect(report.drops).toEqual({
      'simplyrecipes.com: unreadable (http 403)': 1,
      'epicurious.com: unreadable (too_large)': 1,
      'delish.com: unreadable (timeout)': 1,
    });
  });

  it('never reads social, video, shop or Spoonacular pages', async () => {
    const blocked = ['https://www.pinterest.com/pin/1', 'https://www.youtube.com/watch?v=1', 'https://www.instagram.com/p/1',
      'https://www.facebook.com/x', 'https://www.tiktok.com/@a/video/1', 'https://www.reddit.com/r/recipes/1', 'https://www.amazon.com/dp/1',
      'https://spoonacular.com/recipes/x', 'https://en.wikipedia.org/wiki/Taco'];
    search.mockResolvedValue(blocked.map((url) => ({ url, title: 'x' })));
    expect(await searchSites('x')).toEqual([]);
    expect(fetchPage).not.toHaveBeenCalled();
  });

  const fullPage = (name: string, steps = 1, ingredients = 3) =>
    `<script type="application/ld+json">${JSON.stringify({
      '@type': 'Recipe', name, image: `https://img.example.test/${name}.jpg`,
      recipeIngredient: Array.from({ length: ingredients }, (_, i) => `${i + 1} thing`),
      recipeInstructions: Array.from({ length: steps }, (_, i) => ({ '@type': 'HowToStep', text: `Step ${i + 1}.` })),
    })}</script>`;

  it('takes an open-web recipe with a photo, 3+ ingredients and steps, after the trusted ones, named by its host', async () => {
    search.mockResolvedValue([
      { url: 'https://www.homecook.test/tacos', title: 'Tacos' },
      { url: 'https://www.simplyrecipes.com/a', title: 'a' },
    ]);
    fetchPage.mockImplementation(async (url: string) => fullPage(url.includes('homecook') ? 'Home tacos' : 'AR tacos'));
    const options = await searchSites('tacos');
    expect(options.map((o) => [o.title, o.site])).toEqual([['AR tacos', 'Simply Recipes'], ['Home tacos', 'homecook.test']]);
  });

  it('holds open-web recipes to a higher bar: no steps or under 3 ingredients is dropped', async () => {
    search.mockResolvedValue([
      { url: 'https://a.test/1', title: '1' }, { url: 'https://b.test/2', title: '2' }, { url: 'https://c.test/3', title: '3' },
    ]);
    fetchPage.mockImplementation(async (url: string) =>
      url.includes('a.test') ? fullPage('No steps', 0) : url.includes('b.test') ? fullPage('Two things', 1, 2) : fullPage('Good'));
    expect((await searchSites('x')).map((o) => o.title)).toEqual(['Good']);
  });

  it('reads at most two pages from any one open-web host', async () => {
    search.mockResolvedValue([1, 2, 3, 4].map((i) => ({ url: `https://same.test/r${i}`, title: `r${i}` })));
    fetchPage.mockImplementation(async (url: string) => fullPage(url));
    await searchSites('x');
    expect(fetchPage).toHaveBeenCalledTimes(2);
  });

  it('uses the fixture options when RECIPE_SEARCH_FAKE=1', async () => {
    process.env.RECIPE_SEARCH_FAKE = '1';
    const options = await searchSites('tacos');
    expect(options.some((o) => o.title === 'Chicken tacos' && o.site === 'Allrecipes' &&
      o.image === 'https://images.example.test/tacos.jpg')).toBe(true);
    expect(search).not.toHaveBeenCalled();
  });

  it('resolves a relative image against the page and clamps long fields so options fit the schema', async () => {
    search.mockResolvedValue([{ url: 'https://www.delish.com/cooking/r/', title: 't' }]);
    fetchPage.mockResolvedValue(
      `<script type="application/ld+json">${JSON.stringify({
        '@type': 'Recipe', name: 'T'.repeat(300), image: '/photos/x.jpg',
        recipeIngredient: Array.from({ length: 100 }, () => 'x'.repeat(500)),
      })}</script>`,
    );
    const [o] = await searchSites('x');
    expect(o.image).toBe('https://www.delish.com/photos/x.jpg');
    expect(o.title).toHaveLength(120);
    expect(o.ingredients).toHaveLength(80);
    expect(o.ingredients[0]).toHaveLength(300);
    expect(RecipeOptionSchema.safeParse(o).success).toBe(true);
  });

  it('drops a page whose only image is javascript:', async () => {
    search.mockResolvedValue([{ url: 'https://www.delish.com/a', title: 't' }]);
    fetchPage.mockResolvedValue('<script type="application/ld+json">{"@type":"Recipe","name":"R","image":"javascript:alert(1)"}</script>');
    expect(await searchSites('x')).toEqual([]);
  });
});

describe('RecipeOptionSchema urls', () => {
  const ok = { source: 'sites', url: 'https://a.test/r', site: 'A', title: 'T', image: 'https://a.test/i.jpg',
    rating: null, ratingCount: null, likes: null, totalMinutes: null, servings: null, ingredients: [], structured: null };
  it.each(['javascript:alert(1)', 'data:text/html,hi', 'ftp://a.test/x'])('rejects %s in url and image', (bad) => {
    expect(RecipeOptionSchema.safeParse({ ...ok, url: bad }).success).toBe(false);
    expect(RecipeOptionSchema.safeParse({ ...ok, image: bad }).success).toBe(false);
  });
  it('accepts http and https', () => {
    expect(RecipeOptionSchema.safeParse({ ...ok, url: 'http://a.test/r' }).success).toBe(true);
  });
});

describe('searchRecipes ordering', () => {
  const sitePage = (name: string, rating?: { v: number; n: number }) =>
    `<script type="application/ld+json">${JSON.stringify({
      '@type': 'Recipe', name, image: `https://img.example.test/${name}.jpg`, recipeIngredient: ['1 thing'],
      ...(rating ? { aggregateRating: { ratingValue: rating.v, ratingCount: rating.n } } : {}),
    })}</script>`;

  it('ranks open-web recipes below the trusted sites, however loved', async () => {
    delete process.env.SPOONACULAR_API_KEY;
    search.mockResolvedValue([
      { url: 'https://open.test/x', title: 'x' },
      { url: 'https://www.simplyrecipes.com/a', title: 'a' },
    ]);
    fetchPage.mockImplementation(async (url: string) =>
      url.includes('open.test')
        ? `<script type="application/ld+json">${JSON.stringify({ '@type': 'Recipe', name: 'Open loved', image: 'https://img.example.test/o.jpg',
            recipeIngredient: ['1 a', '2 b', '3 c'], recipeInstructions: [{ '@type': 'HowToStep', text: 'Cook.' }],
            aggregateRating: { ratingValue: 5, ratingCount: 9000 } })}</script>`
        : sitePage('Trusted plain'));
    const { searchRecipes } = await import('@/lib/recipes/search');
    const r = await searchRecipes('x');
    expect(r.options.map((o) => o.title)).toEqual(['Trusted plain', 'Open loved']);
  });

  it('puts the most loved first, stably, after merging sites with Spoonacular', async () => {
    process.env.SPOONACULAR_API_KEY = 'k';
    search.mockResolvedValue([
      { url: 'https://www.simplyrecipes.com/a', title: 'a' },
      { url: 'https://www.simplyrecipes.com/b', title: 'b' },
    ]);
    fetchPage.mockImplementation(async (url: string) =>
      url.endsWith('/a') ? sitePage('Unrated') : sitePage('Beloved', { v: 4.7, n: 2000 }));
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ results: [
      { title: 'Spoon unrated', image: 'https://i.example.test/1.jpg', sourceUrl: 'https://x.example.test/1', extendedIngredients: [] },
      { title: 'Spoon liked', image: 'https://i.example.test/2.jpg', sourceUrl: 'https://x.example.test/2', aggregateLikes: 9000, extendedIngredients: [] },
    ] }), { status: 200 }));
    const { searchRecipes } = await import('@/lib/recipes/search');
    const r = await searchRecipes('x');
    expect(r.options.map((o) => o.title)).toEqual(['Spoon liked', 'Beloved', 'Unrated', 'Spoon unrated']);
    expect(r.options[0].likes).toBe(9000);
    vi.unstubAllGlobals();
  });
});

describe('steps and facts on options', () => {
  const huge: RecipeOption = {
    source: 'sites', url: 'https://a.test/r', site: 'A', title: 'T', image: 'https://a.test/i.jpg',
    rating: 9.2, ratingCount: 812.5, likes: null, totalMinutes: 4320, servings: 4, ingredients: [], structured: null,
    steps: Array.from({ length: 300 }, () => 'x'.repeat(20_000)),
  };

  it('clampOption keeps at most 30,000 characters of steps and only believable numbers', () => {
    const o = clampOption(huge)!;
    expect(o.steps).toHaveLength(30);
    expect(o.steps.every((s) => s.length === 1000)).toBe(true);
    expect(o.rating).toBeNull();
    expect(o.ratingCount).toBe(812);
    expect(o.totalMinutes).toBeNull();
    expect(RecipeOptionSchema.safeParse(o).success).toBe(true);
  });

  it('clampOption leaves an option with no steps an empty list', () => {
    expect(clampOption({ ...huge, steps: [] })!.steps).toEqual([]);
  });

  beforeEach(() => {
    search.mockReset();
    fetchPage.mockReset();
    delete process.env.RECIPE_SEARCH_FAKE;
  });
  afterEach(() => {
    delete process.env.RECIPE_SEARCH_FAKE;
  });

  it('flattens HowToSection steps from the page, in order', async () => {
    search.mockResolvedValue([{ url: 'https://www.delish.com/r', title: 't' }]);
    fetchPage.mockResolvedValue(
      `<script type="application/ld+json">${JSON.stringify({
        '@type': 'Recipe', name: 'Sections', image: 'https://img.example.test/s.jpg', recipeIngredient: ['1 thing'],
        recipeInstructions: [
          { '@type': 'HowToSection', name: 'Sauce', itemListElement: [
            { '@type': 'HowToStep', text: 'Melt the <b>butter</b>.' },
            { '@type': 'HowToStep', text: 'Whisk in flour.' },
          ] },
          { '@type': 'HowToSection', name: 'Pasta', itemListElement: [{ '@type': 'HowToStep', text: 'Boil the pasta.' }] },
        ],
      })}</script>`,
    );
    const [o] = await searchSites('x');
    expect(o.steps).toEqual(['Melt the butter.', 'Whisk in flour.', 'Boil the pasta.']);
  });

  describe('with RECIPE_SEARCH_FAKE=1', () => {
    beforeEach(() => {
      process.env.RECIPE_SEARCH_FAKE = '1';
    });

    it('the fake Chicken tacos carries two stovetop steps', async () => {
      const o = (await searchSites('tacos')).find((x) => x.title === 'Chicken tacos')!;
      expect(o.steps).toEqual(['Cook the chicken in a skillet over medium heat.', 'Warm the tortillas and fill them.']);
    });
  });
});

describe('searchRecipes pages', () => {
  beforeEach(() => {
    search.mockReset();
    fetchPage.mockReset();
    delete process.env.RECIPE_SEARCH_FAKE;
  });

  it('says whether there is more, and reports why pages were dropped', async () => {
    search.mockResolvedValue(Array.from({ length: 20 }, (_, i) => ({ url: `https://www.simplyrecipes.com/r${i}`, title: `T${i}` })));
    // The good pages answer a moment after the blocked one fails, so the search has stopped for 12 cards only after it.
    fetchPage.mockImplementation(async (url: string) =>
      url.endsWith('r0') ? Promise.reject(new Error('blocked')) : new Promise((r) => setTimeout(() => r(page(`R ${url}`)), 5)),
    );
    const { searchRecipes } = await import('@/lib/recipes/search');
    const r = await searchRecipes('curry', undefined, 0);
    expect(r.more).toBe(true);
    // 19 pages had cards: the first 12 are shown and the search stops waiting for the other 7 (Dec 18 speed pass).
    expect(r.drops).toEqual({ 'simplyrecipes.com: unreadable': 1, 'simplyrecipes.com: not waited for': 7 });
  });

  it('a later page also brings Spoonacular\'s next results', async () => {
    process.env.SPOONACULAR_API_KEY = 'k';
    search.mockResolvedValue([{ url: 'https://www.simplyrecipes.com/only', title: 'o' }]);
    fetchPage.mockImplementation(async () => page('Only one'));
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ totalResults: 9, results: [
      { title: 'Spoon later', image: 'https://i.example.test/9.jpg', sourceUrl: 'https://x.example.test/9', extendedIngredients: [] },
    ] }), { status: 200 }));
    const { searchRecipes } = await import('@/lib/recipes/search');
    const r = await searchRecipes('curry', undefined, 1);
    expect(r.options.map((o) => o.source).sort()).toEqual(['sites', 'spoonacular']);
    vi.unstubAllGlobals();
    delete process.env.SPOONACULAR_API_KEY;
  });
});
