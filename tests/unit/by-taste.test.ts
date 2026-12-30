import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isLeftOut } from '@/lib/domain/likes';
import { discoverByTaste } from '@/lib/recipes/search/by-taste';
import { SourceLimitError } from '@/lib/recipes/search/provider';
import { fetchRecipePageAt } from '@/lib/recipes/import-url';

vi.mock('@/lib/recipes/import-url', async (orig) => ({
  ...(await orig<typeof import('@/lib/recipes/import-url')>()),
  fetchRecipePageAt: vi.fn(),
}));

const spoon = vi.fn();
const ING = ['1 lb chicken thighs', '1 cup rice', '1 yellow onion'];
const WORDS = ['Apple', 'Barley', 'Carrot', 'Daikon', 'Endive', 'Fennel', 'Ginger', 'Hominy', 'Iceberg', 'Jicama', 'Kale', 'Leek'];
/** Dishes of a cuisine: "Thai Apple", "Thai Barley", ... each on its own readable page. */
const list = (cuisine: string, n: number, ing = ING, minutes = 45) => WORDS.slice(0, n).map((w) => ({
  title: `${cuisine} ${w}`, image: 'https://img.spoonacular.com/recipes/1-312x231.jpg', readyInMinutes: minutes,
  sourceUrl: `https://www.budgetbytes.com/${cuisine}-${w}`.toLowerCase().replace(/ /g, '-'),
  extendedIngredients: ing.map((original) => ({ original })),
}));
const page = (ing: string[]) => `<script type="application/ld+json">${JSON.stringify({
  '@type': 'Recipe', name: 'Own page', recipeIngredient: ing, recipeInstructions: ['Cook it.'], totalTime: 'PT30M',
  image: 'https://www.budgetbytes.com/x.jpg',
})}</script>`;

const base = { people: [], savedUrls: new Set<string>(), quick: 0, foods: [] as string[], weekStart: '2026-01-04' };
const asked = () => spoon.mock.calls.map((c) => new URL(String(c[0])).searchParams);

beforeEach(() => {
  delete process.env.RECIPE_SEARCH_FAKE;
  process.env.SPOONACULAR_API_KEY = 'test-key';
  spoon.mockReset();
  spoon.mockImplementation(async (u: URL) => {
    const p = new URL(String(u)).searchParams;
    return new Response(JSON.stringify({ results: p.get('offset') === '0' ? list(p.get('cuisine')!, 12) : [] }), { status: 200 });
  });
  vi.stubGlobal('fetch', spoon);
  vi.mocked(fetchRecipePageAt).mockReset();
  vi.mocked(fetchRecipePageAt).mockImplementation(async (url: string) => ({ html: page(ING), finalUrl: url }));
});

describe('discoverByTaste', () => {
  it('seven recipes and one to spare, taking turns between the tastes, each saying its own', async () => {
    const meter = { braveCalls: 0, spoonacularCalls: 0 };
    const { options } = await discoverByTaste({ ...base, tastes: ['italian', 'mexican', 'thai', 'indian'], want: 7, meter });
    expect(options.map((o) => o.taste)).toEqual(['italian', 'mexican', 'thai', 'indian', 'italian', 'mexican', 'thai', 'indian']);
    expect(options[0].title).toBe('Italian Apple');
    expect(new Set(options.map((o) => o.url)).size).toBe(8);
    expect(asked().map((p) => p.get('cuisine'))).toEqual(['Italian', 'Mexican', 'Thai', 'Indian']);
    expect(meter.spoonacularCalls).toBe(4);
  });

  it('one recipe to spare in all, and each is handed on as soon as it is found', async () => {
    let open = () => {};
    const slow = new Promise<void>((r) => { open = r; });
    vi.mocked(fetchRecipePageAt).mockImplementation(async (url: string) => {
      if (url.includes('thai')) await slow;
      return { html: page(ING), finalUrl: url };
    });
    const got: string[] = [];
    const all = discoverByTaste({ ...base, tastes: ['italian', 'thai'], want: 3, onFound: (o) => got.push(`${o.taste}: ${o.title}`) });
    await vi.waitFor(() => expect(got).toEqual(['italian: Italian Apple', 'italian: Italian Barley']));
    open();
    expect((await all).options).toHaveLength(4);
    expect(got).toHaveLength(4);
    expect(fetchRecipePageAt).toHaveBeenCalledTimes(4);
  });

  it('sends only the taste: nothing about people, foods or allergies', async () => {
    await discoverByTaste({ ...base, tastes: ['middle_eastern'], want: 2, foods: ['rice'] });
    expect([...asked()[0].keys()].sort()).toEqual(['addRecipeInformation', 'cuisine', 'fillIngredients', 'number', 'offset', 'sort', 'type']);
    expect(asked()[0].get('cuisine')).toBe('Middle Eastern');
  });

  it('a short list this week is read from its top', async () => {
    const { options } = await discoverByTaste({ ...base, tastes: ['korean'], want: 2, weekStart: '2026-01-11' });
    expect(asked().map((p) => p.get('offset'))).toEqual(['20', '0']);
    expect(options).toHaveLength(3);
  });

  it('one taste failing leaves the others; all failing is an error, out of points said first', async () => {
    spoon.mockImplementation(async (u: URL) => {
      const c = new URL(String(u)).searchParams.get('cuisine')!;
      return c === 'Thai' ? new Response('{}', { status: 500 }) : new Response(JSON.stringify({ results: list(c, 12) }), { status: 200 });
    });
    const { options } = await discoverByTaste({ ...base, tastes: ['thai', 'greek'], want: 2 });
    expect(options.map((o) => o.taste)).toEqual(['greek', 'greek']);

    spoon.mockImplementation(async (u: URL) =>
      new Response('{}', { status: new URL(String(u)).searchParams.get('cuisine') === 'Thai' ? 500 : 402 }));
    await expect(discoverByTaste({ ...base, tastes: ['thai', 'greek'], want: 2 })).rejects.toBeInstanceOf(SourceLimitError);
  });

  it('the same dish found for two tastes is kept once', async () => {
    spoon.mockImplementation(async (u: URL) => {
      const c = new URL(String(u)).searchParams.get('cuisine')!;
      const shared = { ...list('Shared', 1)[0], title: 'Red Lentil Dal' };
      return new Response(JSON.stringify({ results: [shared, ...list(c, 6)] }), { status: 200 });
    });
    const { options } = await discoverByTaste({ ...base, tastes: ['indian', 'middle_eastern'], want: 3 });
    expect(options.filter((o) => o.title === 'Red Lentil Dal')).toHaveLength(1);
    expect(options).toHaveLength(4);
  });

  it('dinners that use what is at home come first', async () => {
    spoon.mockImplementation(async (u: URL) => {
      const c = new URL(String(u)).searchParams.get('cuisine')!;
      const l = list(c, 6);
      l[4].extendedIngredients = [{ original: '2 cups spinach' }, { original: '1 onion' }, { original: '1 egg' }];
      return new Response(JSON.stringify({ results: l }), { status: 200 });
    });
    const { options } = await discoverByTaste({ ...base, tastes: ['italian'], want: 2, foods: ['spinach'] });
    expect(options[0].title).toBe('Italian Endive');
  });

  it('an allergen never comes back, whatever the taste', async () => {
    const people = [{ id: 'kid', name: 'Kid', allergies: ['shellfish'] }] as never;
    spoon.mockImplementation(async (u: URL) => {
      const c = new URL(String(u)).searchParams.get('cuisine')!;
      return new Response(JSON.stringify({ results: list(c, 8, c === 'Thai' ? ['1 lb shrimp', '1 cup rice', '1 lime'] : ING) }), { status: 200 });
    });
    const { options } = await discoverByTaste({ ...base, people, tastes: ['thai', 'greek'], want: 2 });
    expect(options.length).toBeGreaterThan(0);
    expect(options.every((o) => o.taste === 'greek')).toBe(true);
  });

  it('each craving is one dinner, first and said, and the tastes share the rest', async () => {
    spoon.mockImplementation(async (u: URL) => {
      const p = new URL(String(u)).searchParams;
      const tacos = list('Tacos', 5).map((r, i) => ({ ...r, cuisines: i === 0 ? ['Mexican', 'Latin American'] : [] }));
      return new Response(JSON.stringify({ results: p.get('query') ? tacos : list(p.get('cuisine')!, 12) }), { status: 200 });
    });
    const { options } = await discoverByTaste({ ...base, tastes: ['italian', 'mexican'], cravings: ['tacos'], want: 5 });
    expect(options.map((o) => [o.taste, o.craving])).toEqual([
      ['mexican', 'tacos'], ['italian', undefined], ['mexican', undefined], ['italian', undefined], ['mexican', undefined], ['italian', undefined],
    ]);
    const q = asked().find((p) => p.get('query'))!;
    expect([q.get('query'), q.get('cuisine')]).toEqual(['tacos', 'Italian,Mexican']);
  });

  it('a craving the picked cuisines have little of is looked for in any, and a loose match is not said to be it', async () => {
    spoon.mockImplementation(async (u: URL) => {
      const p = new URL(String(u)).searchParams;
      return new Response(JSON.stringify({ results: p.get('query') && p.get('cuisine') ? [] : list('Greek', 5) }), { status: 200 });
    });
    const { options } = await discoverByTaste({ ...base, tastes: ['greek'], cravings: ['ramen'], want: 1 });
    expect(asked().map((p) => p.get('cuisine'))).toEqual(['Greek', null]);
    expect(options).toHaveLength(1);
    expect(options[0].craving).toBeUndefined();
  });

  it('cravings and no taste: the rest come as they usually do', async () => {
    const usual = vi.fn(async () => list('Usual', 8).map((r) => ({
      title: r.title, image: r.image, url: r.sourceUrl, ingredients: r.extendedIngredients.map((i) => i.original),
    })));
    spoon.mockImplementation(async () => new Response(JSON.stringify({ results: list('Soup', 5) }), { status: 200 }));
    const { options } = await discoverByTaste({ ...base, tastes: [], cravings: ['soup'], want: 3, usual });
    expect(options.map((o) => o.title.split(' ')[0])).toEqual(['Soup', 'Usual', 'Usual', 'Usual']);
    expect(spoon).toHaveBeenCalledTimes(1);
  });

  it('what is left out this week never comes back, by name or on the page, and is never sent', async () => {
    vi.mocked(fetchRecipePageAt).mockImplementation(async (url: string) => ({
      html: page(url.endsWith('-barley') ? [...ING, '8 oz cremini mushrooms'] : ING), finalUrl: url,
    }));
    const { options } = await discoverByTaste({
      ...base, tastes: ['italian'], want: 3, leftOut: (t, l) => isLeftOut(['apple', 'mushrooms'], t, l),
    });
    expect(options.map((o) => o.title)).toEqual(['Italian Carrot', 'Italian Daikon', 'Italian Endive']); // the barley's page took one of four reads
    expect(spoon.mock.calls.map((c) => String(c[0])).join()).not.toMatch(/mushroom|apple/i);
  });
});
