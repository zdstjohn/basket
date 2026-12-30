import { beforeEach, describe, expect, it, vi } from 'vitest';

const fetchPageAt = vi.fn();
vi.mock('@/lib/recipes/import-url', async (orig) => ({
  ...(await orig<typeof import('@/lib/recipes/import-url')>()),
  fetchRecipePageAt: (...a: unknown[]) => fetchPageAt(...a),
}));

import { RecipeOptionSchema } from '@/lib/ai/schemas';
import { familyOfFive } from '@/lib/fixtures/household';
import { urlKey } from '@/lib/domain/plan';
import type { Person } from '@/lib/domain/types';
import type { ExtractedRecipe } from '@/lib/recipes/jsonld';
import { discoverNew, finder, readOwnPage, type LookUp, type NotePage, type OwnPage } from '@/lib/recipes/search/discover';
import { fakeLeads, fakeOwnPage } from '@/lib/recipes/search/fake';
import type { RecipeOption } from '@/lib/recipes/search/provider';
import type { Lead } from '@/lib/recipes/search/spoonacular';

const people: Person[] = familyOfFive.map((p) => (p.id === 'son' ? { ...p, allergies: ['tree nuts'] } : p));

const lead = (slug: string, over: Partial<Lead> = {}): Lead => ({
  title: `Lead ${slug}`,
  image: `https://img.spoonacular.com/recipes/${slug}-636x393.jpg`,
  url: `https://www.budgetbytes.com/${slug}`,
  ingredients: ['1 lb chicken thighs', '1 cup rice', '1 yellow onion'],
  ...over,
});

const recipe = (over: Partial<ExtractedRecipe> = {}): ExtractedRecipe => ({
  name: 'Page name',
  servings: 4,
  ingredients: ['1 lb chicken thighs', '1 cup long grain rice', '1 yellow onion', '2 cloves garlic'],
  steps: ['Brown the chicken.', 'Simmer with the rice.'],
  image: 'https://www.budgetbytes.com/page.jpg',
  rating: 4.6,
  ratingCount: 120,
  totalMinutes: 35,
  ...over,
});

/** A reader spy that answers each page as itself, unless `pages` says otherwise. */
const reader = (pages: Record<string, OwnPage | null> = {}) =>
  vi.fn(async (url: string): Promise<OwnPage | null> => (url in pages ? pages[url] : { recipe: recipe(), finalUrl: url }));

const none = new Set<string>();

describe('discoverNew', () => {
  it('drops a lead already saved, whatever its case, trailing slash, hash, scheme or www', async () => {
    const saved = new Set(['https://budgetbytes.com/a', 'http://www.budgetbytes.com/b/', 'https://budgetbytes.com/c#top'].map(urlKey));
    const read = reader();
    const out = await discoverNew({
      leads: [
        lead('a', { url: 'HTTPS://WWW.BUDGETBYTES.COM/a' }),
        lead('b', { url: 'https://budgetbytes.com/b' }),
        lead('c', { url: 'https://www.budgetbytes.com/c/#jump' }),
        lead('d'),
      ],
      people, savedUrls: saved, want: 3, read,
    });
    expect(read.mock.calls.map((c) => c[0])).toEqual(['https://www.budgetbytes.com/d']);
    expect(out.map((o) => o.url)).toEqual(['https://www.budgetbytes.com/d']);
  });

  it('drops a lead that is not http(s) without reading it', async () => {
    const read = reader();
    await discoverNew({ leads: [lead('a', { url: 'ftp://budgetbytes.com/a' }), lead('b', { url: 'not a url' })], people, savedUrls: none, want: 1, read });
    expect(read).not.toHaveBeenCalled();
  });

  it('drops a lead whose Spoonacular strings hold an allergen, with no page read', async () => {
    const read = reader();
    const out = await discoverNew({
      leads: [lead('nutty', { ingredients: ['1 lb cod', '1 cup sliced almonds'] }), lead('plain')],
      people, savedUrls: none, want: 1, read,
    });
    expect(read.mock.calls.map((c) => c[0])).toEqual(['https://www.budgetbytes.com/plain']);
    expect(out.map((o) => o.title)).toEqual(['Lead plain']);
  });

  it('0.8.2: drops a lead or a page whose name holds an allergen', async () => {
    const read = reader({ 'https://www.budgetbytes.com/b': { recipe: recipe({ name: 'Almond crusted cod' }), finalUrl: 'https://www.budgetbytes.com/b' } });
    const out = await discoverNew({
      leads: [lead('a', { title: 'Pecan chicken' }), lead('b'), lead('plain')],
      people, savedUrls: none, want: 3, read,
    });
    expect(read.mock.calls.map((c) => c[0])).toEqual(['https://www.budgetbytes.com/b', 'https://www.budgetbytes.com/plain']);
    expect(out.map((o) => o.title)).toEqual(['Lead plain']);
  });

  it('drops a page whose own ingredients hold an allergen, after reading it', async () => {
    const nutty = 'https://www.budgetbytes.com/nutty';
    const read = reader({ [nutty]: { recipe: recipe({ ingredients: ['1 lb cod', '2 tbsp almond butter', '1 lemon', 'salt'] }), finalUrl: nutty } });
    const out = await discoverNew({ leads: [lead('nutty'), lead('plain')], people, savedUrls: none, want: 3, read });
    expect(read.mock.calls.map((c) => c[0])).toContain(nutty);
    expect(out.map((o) => o.title)).toEqual(['Lead plain']);
  });

  it('drops a page that ends on spoonacular.com, or on a saved recipe', async () => {
    const a = 'https://www.budgetbytes.com/a';
    const b = 'https://www.budgetbytes.com/b';
    const read = reader({
      [a]: { recipe: recipe(), finalUrl: 'https://spoonacular.com/recipes/a-1' },
      [b]: { recipe: recipe(), finalUrl: 'https://www.budgetbytes.com/saved-one' },
    });
    const out = await discoverNew({
      leads: [lead('a'), lead('b'), lead('c')],
      people, savedUrls: new Set([urlKey('https://budgetbytes.com/saved-one/')]), want: 3, read,
    });
    expect(out.map((o) => o.title)).toEqual(['Lead c']);
    expect(out.map((o) => o.url)).toEqual(['https://www.budgetbytes.com/c']);
  });

  it('uses the final address as the option url, and names the site from it', async () => {
    const a = 'https://www.budgetbytes.com/a';
    const read = reader({ [a]: { recipe: recipe(), finalUrl: 'https://www.pinchofyum.com/moved' } });
    const [o] = await discoverNew({ leads: [lead('a')], people, savedUrls: none, want: 1, read });
    expect(o.url).toBe('https://www.pinchofyum.com/moved');
    expect(o.site).toBe('Pinch of Yum');
    const unknown = 'https://www.budgetbytes.com/u';
    const read2 = reader({ [unknown]: { recipe: recipe(), finalUrl: 'https://www.someones-kitchen.example/x' } });
    const [u] = await discoverNew({ leads: [lead('u')], people, savedUrls: none, want: 1, read: read2 });
    expect(u.site).toBe('someones-kitchen.example');
  });

  it('skips a page with no recipe or under three ingredients, and reads the next', async () => {
    const a = 'https://www.budgetbytes.com/a';
    const b = 'https://www.budgetbytes.com/b';
    const read = reader({ [a]: null, [b]: { recipe: recipe({ ingredients: ['1 egg', 'salt'] }), finalUrl: b } });
    const out = await discoverNew({ leads: [lead('a'), lead('b'), lead('c')], people, savedUrls: none, want: 1, read });
    expect(read.mock.calls.map((c) => c[0])).toEqual([a, b, 'https://www.budgetbytes.com/c']);
    expect(out.map((o) => o.title)).toEqual(['Lead c']);
  });

  it('reads as many at a time as are wanted, never more than four pages, and stops at want + 1', async () => {
    let open = 0;
    let most = 0;
    const read = vi.fn(async (url: string): Promise<OwnPage | null> => {
      open++;
      most = Math.max(most, open);
      await new Promise((r) => setTimeout(r, 5));
      open--;
      return url.endsWith('ok') ? { recipe: recipe(), finalUrl: url } : null;
    });
    const leads = ['1', '2', '3', '4', '5', '6'].map((n) => lead(n));
    const empty = await discoverNew({ leads, people, savedUrls: none, want: 3, read });
    expect(read).toHaveBeenCalledTimes(4);
    expect(most).toBe(4);
    expect(empty).toEqual([]);

    const good = ['1', '2', '3', '4', '5', '6'].map((n) => lead(`${n}-ok`));
    const read2 = reader();
    expect(await discoverNew({ leads: good, people, savedUrls: none, want: 1, read: read2 })).toHaveLength(2);
    expect(read2).toHaveBeenCalledTimes(2);
    const read3 = reader();
    expect(await discoverNew({ leads: good, people, savedUrls: none, want: 3, read: read3 })).toHaveLength(4);
    expect(read3).toHaveBeenCalledTimes(4);
    const read4 = reader();
    expect(await discoverNew({ leads: good, people, savedUrls: none, want: 2, read: read4 })).toHaveLength(3);
    expect(read4).toHaveBeenCalledTimes(3);
  });

  it('builds a sites option from the page: facts and photo from the page, title from the lead', async () => {
    const a = 'https://www.budgetbytes.com/a';
    const read = reader();
    const [o] = await discoverNew({ leads: [lead('a')], people, savedUrls: none, want: 1, read });
    expect(o).toEqual({
      source: 'sites', url: a, site: 'Budget Bytes', title: 'Lead a',
      image: 'https://www.budgetbytes.com/page.jpg',
      rating: 4.6, ratingCount: 120, likes: null, totalMinutes: 35, servings: 4,
      ingredients: recipe().ingredients, structured: null, steps: recipe().steps,
    });
    expect(RecipeOptionSchema.safeParse(o).success).toBe(true);
  });

  it("uses the page's picture when the lead has none, and drops one with neither", async () => {
    const b = 'https://www.budgetbytes.com/b';
    const read = reader({ [b]: { recipe: recipe({ image: null }), finalUrl: b } });
    // Without one of its own, a page keeps Spoonacular's small copy.
    const [small] = await discoverNew({ leads: [lead('b')], people, savedUrls: none, want: 1, read });
    expect(small.image).toBe('https://img.spoonacular.com/recipes/b-636x393.jpg');
    const out = await discoverNew({ leads: [lead('a', { image: '' }), lead('b', { image: '' })], people, savedUrls: none, want: 3, read });
    expect(out.map((o) => o.image)).toEqual(['https://www.budgetbytes.com/page.jpg']);
  });

  it('keeps nothing only Spoonacular had', async () => {
    const out = await discoverNew({
      leads: [lead('a', { ingredients: ['3 tbsp SPOON-ONLY secret sauce', '1 lb chicken thighs'] })],
      people, savedUrls: none, want: 1, read: reader(),
    });
    expect(out).toHaveLength(1);
    expect(JSON.stringify(out)).not.toContain('SPOON-ONLY');
  });

  it('never offers the same page twice', async () => {
    const read = vi.fn(async (): Promise<OwnPage> => ({ recipe: recipe(), finalUrl: 'https://www.budgetbytes.com/same' }));
    const out = await discoverNew({ leads: [lead('a'), lead('b'), lead('c')], people, savedUrls: none, want: 3, read });
    expect(out).toHaveLength(1);
  });

  it('a whole week: eight options for seven, with at most eleven pages read', async () => {
    const leads = Array.from({ length: 20 }, (_, i) => lead(`w${i}`));
    const read = reader();
    expect(await discoverNew({ leads, people, savedUrls: none, want: 7, read })).toHaveLength(8);
    expect(read).toHaveBeenCalledTimes(8);
    const bad = vi.fn(async () => null);
    expect(await discoverNew({ leads, people, savedUrls: none, want: 7, read: bad })).toEqual([]);
    expect(bad).toHaveBeenCalledTimes(11);
  });

  it('the fake leads give orzo and gnocchi for a tree-nut allergy, and the cod without one', async () => {
    const read = vi.fn(async (url: string) => fakeOwnPage(url));
    const out = await discoverNew({ leads: fakeLeads(), people, savedUrls: none, want: 3, read });
    expect(out.map((o) => o.title)).toEqual(['Lemon orzo with peas', 'Sheet pan gnocchi', 'Black bean burrito bowls', 'Skillet chicken and rice']);
    expect(read).toHaveBeenCalledTimes(4);
    expect(out[0]).toMatchObject({ totalMinutes: 25, rating: 4.8, ratingCount: 2140, site: 'Budget Bytes' });
    const all = await discoverNew({ leads: fakeLeads(), people: familyOfFive, savedUrls: none, want: 3, read });
    expect(all.map((o) => o.title)).toEqual(['Lemon orzo with peas', 'Almond crusted cod', 'Sheet pan gnocchi', 'Black bean burrito bowls']);
    for (const o of all) expect(RecipeOptionSchema.safeParse(o).success).toBe(true);
  });
});

describe('readOwnPage', () => {
  beforeEach(() => {
    fetchPageAt.mockReset();
    delete process.env.RECIPE_SEARCH_FAKE;
  });

  const jsonLd = (r: Record<string, unknown>) =>
    `<html><head><script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'Recipe', ...r })}</script></head></html>`;

  it('reads the page at its final address with a 5 s limit', async () => {
    fetchPageAt.mockResolvedValueOnce({
      html: jsonLd({ name: 'Orzo', recipeIngredient: ['1 cup orzo', '1 lemon', '1 cup peas'], image: '/orzo.jpg' }),
      finalUrl: 'https://www.budgetbytes.com/moved',
    });
    const page = await readOwnPage('https://www.budgetbytes.com/orzo');
    expect(fetchPageAt).toHaveBeenCalledWith('https://www.budgetbytes.com/orzo', { timeoutMs: 5000 });
    expect(page?.finalUrl).toBe('https://www.budgetbytes.com/moved');
    expect(page?.recipe.ingredients).toEqual(['1 cup orzo', '1 lemon', '1 cup peas']);
    expect(page?.recipe.image).toBe('https://www.budgetbytes.com/orzo.jpg');
  });

  it('is null when the fetch throws or the page has no recipe', async () => {
    fetchPageAt.mockRejectedValueOnce(new Error('timeout'));
    expect(await readOwnPage('https://www.budgetbytes.com/a')).toBeNull();
    fetchPageAt.mockResolvedValueOnce({ html: '<p>no recipe</p>', finalUrl: 'https://www.budgetbytes.com/a' });
    expect(await readOwnPage('https://www.budgetbytes.com/a')).toBeNull();
  });

  it('never fetches a spoonacular.com address', async () => {
    expect(await readOwnPage('https://spoonacular.com/recipes/x-1')).toBeNull();
    expect(fetchPageAt).not.toHaveBeenCalled();
  });

  it('answers the fake pages under RECIPE_SEARCH_FAKE without fetching', async () => {
    process.env.RECIPE_SEARCH_FAKE = '1';
    const [orzo] = fakeLeads();
    const page = await readOwnPage(orzo.url);
    expect(fetchPageAt).not.toHaveBeenCalled();
    expect(page).toEqual(fakeOwnPage(orzo.url));
    expect(page?.finalUrl).toBe(orzo.url);
    delete process.env.RECIPE_SEARCH_FAKE;
  });
});

describe('discoverNew when pages cannot be read', () => {
  const DISHES = ['Beef Stroganoff', 'Chicken Tikka Masala', 'Shrimp Scampi', 'Turkey Meatloaf', 'Vegetable Lasagna', 'Pork Carnitas', 'Lentil Curry', 'Fish Chowder', 'Lamb Tagine', 'Tofu Stir Fry'];
  const slug = (s: string) => s.toLowerCase().replace(/ /g, '-');
  const on = (host: string, title: string, over: Partial<Lead> = {}) => lead(slug(title), { title, url: `https://${host}/${slug(title)}`, ...over });
  const card = (title: string, over: Partial<RecipeOption> = {}): RecipeOption => ({
    source: 'sites', url: `https://www.recipetineats.com/${slug(title)}/`, site: 'RecipeTin Eats', title, image: 'https://www.recipetineats.com/x.jpg',
    rating: null, ratingCount: null, likes: null, totalMinutes: 40, servings: 4, ingredients: recipe().ingredients, structured: null, steps: ['Cook it.'], ...over,
  });
  /** The web: each dish has `cards`, and the first that passes is given. */
  const web = (cards: Record<string, RecipeOption[]> = {}) =>
    vi.fn<LookUp>(async (title, o) => (cards[title] ?? [card(title)]).find(o.ok) ?? null);

  it('never reads a site known to refuse servers, and looks its dishes up by name in the leads’ order', async () => {
    const read = reader();
    const lookUp = web();
    const out = await discoverNew({
      leads: [on('www.foodista.com', DISHES[0]), on('www.budgetbytes.com', DISHES[1]), on('www.foodista.com', DISHES[2]), on('www.foodista.com', DISHES[3])],
      people, savedUrls: none, want: 2, read, lookUp,
    });
    expect(read.mock.calls.map((c) => c[0])).toEqual(['https://www.budgetbytes.com/chicken-tikka-masala']);
    expect(lookUp.mock.calls.map((c) => c[0])).toEqual([DISHES[0], DISHES[2]]);
    expect(out.map((o) => o.title)).toEqual([DISHES[1], DISHES[0], DISHES[2]]);
  });

  it('a site that refuses now is not asked again, and the next site gets the reads', async () => {
    const drops: Record<string, number> = {};
    const read = vi.fn(async (url: string, note?: NotePage): Promise<OwnPage | null> => {
      await new Promise((r) => setTimeout(r, 1));
      if (!url.includes('grumpy.example')) return { recipe: recipe(), finalUrl: url };
      note?.('unreadable (http 429)', true);
      return null;
    });
    const out = await discoverNew({
      leads: [...DISHES.slice(0, 5).map((d) => on('www.grumpy.example', d)), on('www.budgetbytes.com', DISHES[5]), on('www.budgetbytes.com', DISHES[6])],
      people, savedUrls: none, want: 1, read, drops,
    });
    expect(read.mock.calls.filter((c) => c[0].includes('grumpy.example'))).toHaveLength(2); // the first pair, asked together
    expect(out.map((o) => o.title)).toEqual([DISHES[5], DISHES[6]]);
    expect(drops).toEqual({ 'grumpy.example: unreadable (http 429)': 2 });
  });

  it('a dish is looked up the moment no page is left for it, not once every page is in', async () => {
    let open: (v: OwnPage | null) => void = () => {};
    const slow = new Promise<OwnPage | null>((r) => { open = r; });
    const lookUp = web({ [DISHES[1]]: [card(DISHES[1])], [DISHES[2]]: [card(DISHES[2])] });
    const took: string[] = [];
    const all = finder({
      leads: [on('www.budgetbytes.com', DISHES[0]), on('www.foodista.com', DISHES[1]), on('www.foodista.com', DISHES[2])],
      people, savedUrls: none, read: () => slow, lookUp, take: (o) => took.push(o.title) > 0,
    }).find(2);
    await vi.waitFor(() => expect(took).toEqual([DISHES[1]]));
    expect(lookUp).toHaveBeenCalledTimes(1); // the page still loading may be the other one: no search is bought for it
    open(null);
    expect((await all).map((o) => o.title)).toEqual([DISHES[1], DISHES[0]]); // its page gave nothing, so it is found by name
  });

  it('a recipe another search already has is passed over, and its dish is not looked up', async () => {
    const lookUp = web({ [DISHES[1]]: [card(DISHES[1])], [DISHES[2]]: [card(DISHES[2])] });
    const out = await finder({
      leads: [on('www.budgetbytes.com', DISHES[0]), on('www.foodista.com', DISHES[1]), on('www.foodista.com', DISHES[2])],
      people, savedUrls: none, read: reader(), lookUp, take: (o) => o.title !== DISHES[0], taken: (t) => t === DISHES[1],
    }).find(1);
    expect(out.map((o) => o.title)).toEqual([DISHES[2]]);
    expect(lookUp).toHaveBeenCalledTimes(1);
  });

  it('asked again, it goes on where it stopped', async () => {
    const read = reader();
    const f = finder({ leads: DISHES.map((d) => on('www.budgetbytes.com', d)), people, savedUrls: none, read });
    expect((await f.find(2)).map((o) => o.title)).toEqual(DISHES.slice(0, 2));
    expect((await f.find(1)).map((o) => o.title)).toEqual([DISHES[2]]);
    expect(read).toHaveBeenCalledTimes(3);
  });

  it('looks nothing up when the leads’ own pages are enough', async () => {
    const lookUp = web();
    await discoverNew({ leads: DISHES.map((d) => on('www.budgetbytes.com', d)), people, savedUrls: none, want: 2, read: reader(), lookUp });
    expect(lookUp).not.toHaveBeenCalled();
  });

  it('a dish found elsewhere passes the same checks: no allergen, not saved, not the same dish twice', async () => {
    const lookUp = web({
      [DISHES[0]]: [card(DISHES[0], { ingredients: ['1 lb beef', '1 cup chopped walnuts', '1 onion'] })],
      [DISHES[1]]: [card(DISHES[1], { url: 'https://www.saved.example/tikka' })],
      [DISHES[2]]: [card('Easy Shrimp Scampi Recipe')],
      [DISHES[3]]: [card('Best Shrimp Scampi', { url: 'https://www.other.example/scampi' })],
    });
    const out = await discoverNew({
      leads: DISHES.slice(0, 5).map((d) => on('www.foodista.com', d)), people, savedUrls: new Set([urlKey('https://www.saved.example/tikka')]), want: 3, read: reader(), lookUp,
    });
    expect(out.map((o) => o.title)).toEqual(['Easy Shrimp Scampi Recipe', DISHES[4]]);
  });

  it('never looks up a dish the family has saved, or one whose own page held an allergen', async () => {
    const nutty = 'https://www.budgetbytes.com/pork-carnitas';
    const lookUp = web();
    const out = await discoverNew({
      leads: [on('www.foodista.com', 'White Chicken Chili'), on('www.budgetbytes.com', 'Pork Carnitas'), on('www.foodista.com', 'Lentil Curry')],
      people, savedUrls: new Set([urlKey('https://www.delish.com/a57946/easy-white-chicken-chili-recipe/')]), want: 2,
      read: reader({ [nutty]: { recipe: recipe({ ingredients: ['1 lb pork', '1 cup sliced almonds', '1 onion'] }), finalUrl: nutty } }), lookUp,
    });
    expect(lookUp.mock.calls.map((c) => c[0])).toEqual(['Lentil Curry']);
    expect(out.map((o) => o.title)).toEqual(['Lentil Curry']);
  });

  it('tries a few more dishes when the web has no page for one, and then stops', async () => {
    const some = vi.fn<LookUp>(async (title) => (DISHES.indexOf(title) < 2 ? null : card(title)));
    const leads = DISHES.map((d) => on('www.foodista.com', d));
    expect(await discoverNew({ leads, people, savedUrls: none, want: 4, read: reader(), lookUp: some })).toHaveLength(5);
    expect(some).toHaveBeenCalledTimes(7);
    const nothing = vi.fn<LookUp>(async () => { throw new Error('Brave search failed: HTTP 500'); });
    const drops: Record<string, number> = {};
    expect(await discoverNew({ leads, people, savedUrls: none, want: 4, read: reader(), lookUp: nothing, drops })).toEqual([]);
    expect(nothing).toHaveBeenCalledTimes(8);
    expect(drops['web search: Brave search failed: HTTP 500']).toBe(8);
  });

  it('says when a dish looked quick, so a quick page is chosen for it', async () => {
    const lookUp = web();
    await discoverNew({ leads: [on('www.foodista.com', DISHES[0], { minutes: 20 }), on('www.foodista.com', DISHES[1], { minutes: 90 })], people, savedUrls: none, want: 1, read: reader(), lookUp });
    expect(lookUp.mock.calls.map((c) => c[1].quick)).toEqual([true, false]);
  });

  it('a dish with no page of its own is looked up by name, and never read', async () => {
    const read = reader();
    const out = await discoverNew({ leads: [lead('x', { title: DISHES[0], url: '' }), lead('y', { title: DISHES[1], url: '' })], people, savedUrls: none, want: 1, read, lookUp: web() });
    expect(read).not.toHaveBeenCalled();
    expect(out.map((o) => o.title)).toEqual([DISHES[0], DISHES[1]]);
  });
});
