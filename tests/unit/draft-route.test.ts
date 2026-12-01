import { beforeEach, describe, expect, it, vi } from 'vitest';
import { familyOfFive } from '@/lib/fixtures/household';
import { tacos } from '@/lib/fixtures/tacos';
import type { RecipeOption } from '@/lib/recipes/search/provider';

const getUser = vi.fn();
const getMyHousehold = vi.fn();
const updateHousehold = vi.fn();
const aiGate = vi.fn();
const recordUsage = vi.fn();
const searchRecipes = vi.fn();
const fetchRecipePage = vi.fn();

vi.mock('@/lib/db/server', () => ({ createServerClient: async () => ({ auth: { getUser } }) }));
vi.mock('@/lib/db/queries/household', () => ({
  getMyHousehold: (...a: unknown[]) => getMyHousehold(...a),
  listPeople: async () => familyOfFive,
  updateHousehold: (...a: unknown[]) => updateHousehold(...a),
}));
vi.mock('@/lib/ai/usage', async (orig) => ({
  ...(await orig<typeof import('@/lib/ai/usage')>()),
  aiGate: (...a: unknown[]) => aiGate(...a),
  recordUsage: (...a: unknown[]) => recordUsage(...a),
}));
vi.mock('@/lib/recipes/search', () => ({ searchRecipes: (...a: unknown[]) => searchRecipes(...a) }));
vi.mock('@/lib/recipes/import-url', async (orig) => ({
  ...(await orig<typeof import('@/lib/recipes/import-url')>()),
  fetchRecipePage: (...a: unknown[]) => fetchRecipePage(...a),
}));
vi.mock('@/lib/ai/provider', async (orig) => {
  const m = await orig<typeof import('@/lib/ai/provider')>();
  return { ...m, generateStructured: vi.fn(m.generateStructured) };
});

import { POST as draftPost } from '@/app/api/meals/draft/route';
import { POST as searchPost } from '@/app/api/recipes/search/route';
import { generateStructured } from '@/lib/ai/provider';
import { draftFromOption, draftFromText } from '@/lib/ai/recipes';
import { ImportError } from '@/lib/recipes/import-url';
import { SourceLimitError } from '@/lib/recipes/search/provider';
import { fakeSiteOptions } from '@/lib/recipes/search/fake';

const option: RecipeOption = {
  source: 'sites', url: 'https://www.allrecipes.com/tacos', site: 'Allrecipes', title: 'Chicken tacos',
  image: 'https://images.example.test/tacos.jpg', rating: 4.5, ratingCount: 10, likes: null, totalMinutes: 30,
  servings: 4, ingredients: ['1 lb chicken thighs', '12 corn tortillas', '1 yellow onion'], structured: null, steps: [],
};

const req = (body: unknown) =>
  new Request('http://x.test/api', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });

beforeEach(() => {
  vi.clearAllMocks();
  process.env.AI_FAKE = '1';
  getUser.mockResolvedValue({ data: { user: { id: 'u1' } } });
  getMyHousehold.mockResolvedValue({ id: 'h1', recipe_source: 'sites' });
  aiGate.mockResolvedValue('ok');
  searchRecipes.mockResolvedValue({ options: [], source: 'sites', fellBack: false });
});

describe('POST /api/meals/draft', () => {
  it('401 when signed out', async () => {
    getUser.mockResolvedValue({ data: { user: null } });
    expect((await draftPost(req({ mode: 'text', value: 'x' }))).status).toBe(401);
  });

  it.each([['slow', 'slow_down'], ['busy', 'busy']])('429 %s without calling the model or the provider', async (why, error) => {
    aiGate.mockResolvedValue(why);
    const res = await draftPost(req({ mode: 'option', option }));
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error });
    expect(generateStructured).not.toHaveBeenCalled();
    expect(searchRecipes).not.toHaveBeenCalled();
  });

  it('takes the gate for its household with the draft hold', async () => {
    delete process.env.AI_FAKE;
    aiGate.mockResolvedValue('cap');
    await draftPost(req({ mode: 'option', option }));
    expect(aiGate).toHaveBeenCalledWith(expect.anything(), 'h1', 2);
    process.env.AI_FAKE = '1';
  });

  it('records every Brave call the photo lookup made, even if the lookup then failed', async () => {
    searchRecipes.mockImplementation(async (_q: string, _s: string, meter?: { braveCalls: number }) => {
      if (meter) meter.braveCalls += 2;
      throw new SourceLimitError();
    });
    const res = await draftPost(req({ mode: 'text', value: 'Chicken tacos\n1 lb chicken thighs' }));
    expect(res.status).toBe(200);
    expect(recordUsage.mock.calls.filter((c) => c[2] === 'search')).toHaveLength(2);
  });

  it('402 at the cap without calling the model or the provider', async () => {
    aiGate.mockResolvedValue('cap');
    const res = await draftPost(req({ mode: 'option', option }));
    expect(res.status).toBe(402);
    expect(await res.json()).toEqual({ error: 'cap_reached' });
    expect(generateStructured).not.toHaveBeenCalled();
    expect(searchRecipes).not.toHaveBeenCalled();
    expect(fetchRecipePage).not.toHaveBeenCalled();
  });

  it('200 with a draft for a chosen option, and records parse usage', async () => {
    const res = await draftPost(req({ mode: 'option', option }));
    expect(res.status).toBe(200);
    const draft = await res.json();
    expect(draft.name).toBe('Chicken tacos');
    expect(draft.photo).toEqual({ url: option.image, credit: 'Allrecipes', creditUrl: option.url });
    expect(draft.vegSwap).not.toBeNull();
    expect(recordUsage).toHaveBeenCalledWith(expect.anything(), 'h1', 'parse', expect.any(String), expect.objectContaining({ inputTokens: expect.any(Number) }));
  });

  it('still returns the draft when a usage row is refused, and logs it (no silent loss of the cap count)', async () => {
    recordUsage.mockRejectedValueOnce(new Error('cost_cents violates check'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await draftPost(req({ mode: 'option', option }));
    expect(res.status).toBe(200);
    expect(log).toHaveBeenCalledWith('draft usage bookkeeping failed', 'cost_cents violates check');
    log.mockRestore();
  });

  it('422 unreadable when the model returns schema-invalid output', async () => {
    const res = await draftPost(req({ mode: 'text', value: 'a broken recipe' }));
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: 'unreadable' });
    // The model call cost money even though its answer was unusable.
    expect(recordUsage).toHaveBeenCalledWith(expect.anything(), 'h1', 'parse', expect.any(String), { inputTokens: 100, outputTokens: 50 });
  });

  it('400 when a posted option carries a non-http link or image', async () => {
    expect((await draftPost(req({ mode: 'option', option: { ...option, url: 'javascript:alert(1)' } }))).status).toBe(400);
    expect((await draftPost(req({ mode: 'option', option: { ...option, image: 'data:image/png;base64,AA' } }))).status).toBe(400);
  });

  it('422 with the import error code', async () => {
    fetchRecipePage.mockRejectedValue(new ImportError('blocked_host', 'no'));
    const res = await draftPost(req({ mode: 'text', value: 'http://127.0.0.1/x' }));
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: 'blocked_host' });
  });

  it('400 on a malformed body, without taking the gate', async () => {
    expect((await draftPost(req({ mode: 'nope' }))).status).toBe(400);
    expect(aiGate).not.toHaveBeenCalled();
  });
});

describe('draftFromOption / draftFromText', () => {
  it('copies the option image, site and url into photo and sourceUrl', async () => {
    const d = await draftFromOption(option, familyOfFive);
    expect(d.photo).toEqual({ url: option.image, credit: option.site, creditUrl: option.url });
    expect(d.sourceUrl).toBe(option.url);
    expect(d.ingredients).toEqual(tacos.ingredients);
    expect(d.baseServings).toBe(4);
  });

  it('omits vegSwap when nobody avoids meat', async () => {
    const d = await draftFromOption(option, familyOfFive.map((p) => ({ ...p, diet: 'none' as const })));
    expect(d.vegSwap).toBeNull();
  });

  it('fills a missing photo from the first search option', async () => {
    searchRecipes.mockResolvedValue({
      options: [{ ...option, image: 'https://images.example.test/found.jpg', site: 'Delish', url: 'https://delish.com/t' }],
      source: 'sites', fellBack: false,
    });
    const d = await draftFromText('Chicken tacos\n1 lb chicken thighs\n12 corn tortillas', familyOfFive);
    expect(searchRecipes).toHaveBeenCalledWith('Chicken tacos', expect.anything(), undefined);
    expect(d.photo).toEqual({ url: 'https://images.example.test/found.jpg', credit: 'Delish', creditUrl: 'https://delish.com/t' });
  });

  it('photo is null when the search finds nothing, or fails', async () => {
    expect((await draftFromText('Chicken tacos\n1 lb chicken', familyOfFive)).photo).toBeNull();
    searchRecipes.mockRejectedValue(new SourceLimitError());
    expect((await draftFromText('Chicken tacos\n1 lb chicken', familyOfFive)).photo).toBeNull();
  });
});

describe('a pasted recipe link', () => {
  const ldPage = `<script type="application/ld+json">${JSON.stringify({
    '@type': 'Recipe',
    name: 'Baked chicken tacos',
    recipeIngredient: ['1 lb chicken thighs', '12 corn tortillas'],
    recipeInstructions: [{ '@type': 'HowToStep', text: 'Bake at 400F for 20 minutes.' }],
    totalTime: 'PT35M',
    aggregateRating: { ratingValue: 4.4, ratingCount: 90 },
  })}</script>`;

  it.each(['https://spoonacular.com/recipes/baked-chicken-tacos-123', 'https://www.spoonacular.com/r/1', 'https://SPOONACULAR.com./x'])(
    'from Spoonacular (%s) keeps none of its steps, minutes or rating; the method comes from the title alone',
    async (url) => {
      fetchRecipePage.mockResolvedValue(ldPage);
      const d = await draftFromText(url, familyOfFive);
      expect(d.name).toBe('Baked chicken tacos');
      expect(d.steps).toBeNull();
      expect(d.totalMinutes).toBeNull();
      expect(d.rating).toBeNull();
      expect(d.ratingCount).toBeNull();
      expect(d.likes).toBeNull();
      expect(d.method).toBe('oven'); // "Baked" in the title
    },
  );

  it('from any other site keeps the page facts', async () => {
    fetchRecipePage.mockResolvedValue(ldPage);
    const d = await draftFromText('https://notspoonacular.com/tacos', familyOfFive);
    expect(d.steps).toEqual(['Bake at 400F for 20 minutes.']);
    expect(d.totalMinutes).toBe(35);
    expect(d.rating).toBe(4.4);
    expect(d.ratingCount).toBe(90);
  });
});

describe('POST /api/recipes/search', () => {
  it('429 when the gate says slow or busy, without searching', async () => {
    for (const [why, error] of [['slow', 'slow_down'], ['busy', 'busy']] as const) {
      aiGate.mockResolvedValue(why);
      const res = await searchPost(req({ query: 'tacos', source: 'sites' }));
      expect(res.status).toBe(429);
      expect(await res.json()).toEqual({ error });
    }
    expect(searchRecipes).not.toHaveBeenCalled();
  });

  it('a Brave fallback that made two calls records two searches', async () => {
    searchRecipes.mockImplementation(async (_q: string, _s: string, meter?: { braveCalls: number }) => {
      if (meter) meter.braveCalls += 2;
      return { options: [option], source: 'sites', fellBack: false };
    });
    await searchPost(req({ query: 'tacos', source: 'sites' }));
    expect(recordUsage.mock.calls.filter((c) => c[2] === 'search')).toHaveLength(2);
  });

  it('a search that fails after Brave answered still records it', async () => {
    searchRecipes.mockImplementation(async (_q: string, _s: string, meter?: { braveCalls: number }) => {
      if (meter) meter.braveCalls += 1;
      throw new SourceLimitError();
    });
    const res = await searchPost(req({ query: 'tacos', source: 'sites' }));
    expect(res.status).toBe(429);
    expect(recordUsage.mock.calls.filter((c) => c[2] === 'search')).toHaveLength(1);
  });

  it('401 when signed out; 402 at the cap without searching', async () => {
    getUser.mockResolvedValue({ data: { user: null } });
    expect((await searchPost(req({ query: 'tacos', source: 'sites' }))).status).toBe(401);
    getUser.mockResolvedValue({ data: { user: { id: 'u1' } } });
    aiGate.mockResolvedValue('cap');
    const res = await searchPost(req({ query: 'tacos', source: 'sites' }));
    expect(res.status).toBe(402);
    expect(searchRecipes).not.toHaveBeenCalled();
  });

  it('200 with options; records a search for sites; saves a changed source only', async () => {
    searchRecipes.mockImplementation(async (_q: string, _s: string, meter?: { braveCalls: number }) => {
      if (meter) meter.braveCalls += 1;
      return { options: [option], source: 'sites', fellBack: false };
    });
    const res = await searchPost(req({ query: 'tacos', source: 'sites' }));
    expect(res.status).toBe(200);
    expect((await res.json()).options).toHaveLength(1);
    expect(recordUsage).toHaveBeenCalledWith(expect.anything(), 'h1', 'search', expect.any(String), { inputTokens: 0, outputTokens: 0 });
    expect(updateHousehold).not.toHaveBeenCalled();

    searchRecipes.mockResolvedValue({ options: [option], source: 'spoonacular', fellBack: false });
    recordUsage.mockClear();
    await searchPost(req({ query: 'tacos', source: 'spoonacular' }));
    expect(recordUsage).not.toHaveBeenCalled();
    expect(updateHousehold).toHaveBeenCalledWith(expect.anything(), 'h1', { recipe_source: 'spoonacular' });
  });

  it('429 source_limit when Spoonacular is out of points', async () => {
    searchRecipes.mockRejectedValue(new SourceLimitError());
    const res = await searchPost(req({ query: 'tacos', source: 'spoonacular' }));
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: 'source_limit' });
  });

  it('400 on a bad body, without taking the gate', async () => {
    expect((await searchPost(req({ query: '', source: 'sites' }))).status).toBe(400);
    expect((await searchPost(req({ query: 'x', source: 'bing' }))).status).toBe(400);
    expect(aiGate).not.toHaveBeenCalled();
  });

  it('records each Spoonacular request as a search, so strangers cannot search it for free', async () => {
    searchRecipes.mockImplementation(async (_q: string, _s: string, meter?: { spoonacularCalls: number }) => {
      if (meter) meter.spoonacularCalls += 2;
      return { options: [option], source: 'spoonacular', fellBack: false };
    });
    await searchPost(req({ query: 'tacos', source: 'spoonacular' }));
    const rows = recordUsage.mock.calls.filter((c) => c[2] === 'search');
    expect(rows).toHaveLength(2);
    expect(rows.every((c) => c[3] === 'spoonacular')).toBe(true);
  });
});

describe('vegetarian swap failure', () => {
  const structuredOption: RecipeOption = {
    ...option,
    structured: [
      { canonical: 'chicken thighs', amount: 1, unit: 'lb', role: 'meat' },
      { canonical: 'corn tortillas', amount: 12, unit: 'each', role: 'bakery' },
    ],
  };

  it('still returns the draft, with no swap, when the swap call fails', async () => {
    vi.mocked(generateStructured).mockRejectedValueOnce(new Error('gateway out of credits'));
    const draft = await draftFromOption(structuredOption, familyOfFive);
    expect(draft.name).toBe('Chicken tacos');
    expect(draft.ingredients).toHaveLength(2);
    expect(draft.vegSwap).toBeNull();
  });
});

describe('meal facts travel with the draft', () => {
  const tacosOption = () => fakeSiteOptions('tacos').find((o) => o.title === 'Chicken tacos')!;
  const fakeSteps = ['Warm the tortillas.', 'Cook the filling 10 minutes.'];

  it('option mode: the Chicken tacos fixture keeps its steps, time, method and rating', async () => {
    const res = await draftPost(req({ mode: 'option', option: tacosOption() }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.steps).toEqual(['Cook the chicken in a skillet over medium heat.', 'Warm the tortillas and fill them.']);
    expect(body).toMatchObject({ totalMinutes: 30, rating: 4.7, ratingCount: 1203, likes: null, method: 'stovetop', makeAhead: false });
  });

  it('option mode: an option over the step limits did not come from us and is a bad request', async () => {
    const many = { ...tacosOption(), steps: Array.from({ length: 61 }, (_, i) => `Step ${i}`) };
    const long = { ...tacosOption(), steps: ['x'.repeat(1001)] };
    const total = { ...tacosOption(), steps: Array.from({ length: 31 }, () => 'x'.repeat(1000)) };
    for (const o of [many, long, total]) {
      const res = await draftPost(req({ mode: 'option', option: o }));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'bad_request' });
    }
    expect(aiGate).not.toHaveBeenCalled();
  });

  it('option mode: an open tab from before steps (no steps field) still drafts', async () => {
    const res = await draftPost(req({ mode: 'option', option: { ...option, steps: undefined } }));
    expect(res.status).toBe(200);
    expect((await res.json()).steps).toBeNull();
  });

  it('text mode: keeps the steps and minutes, never a rating, and never logs a step', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const res = await draftPost(req({ mode: 'text', value: 'Chicken tacos\n1 lb chicken thighs\nWarm the tortillas.' }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.steps).toEqual(fakeSteps);
    expect(body).toMatchObject({ totalMinutes: 30, rating: null, ratingCount: null, likes: null, personChanges: [], makeAhead: false });
    expect(body.method).toBeNull(); // the fake's steps name no pan, oven or pot
    const logged = JSON.stringify([...err.mock.calls, ...log.mock.calls]);
    for (const s of fakeSteps) expect(logged).not.toContain(s);
    err.mockRestore();
    log.mockRestore();
  });

  it('text mode: a recipe too long for steps is read again without them, behind its own gate', async () => {
    const res = await draftPost(req({ mode: 'text', value: 'Chicken tacos toolong\n1 lb chicken thighs' }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ steps: null, totalMinutes: null, rating: null, ratingCount: null, likes: null, personChanges: [] });
    expect(body.ingredients).toEqual(tacos.ingredients);
    const calls = vi.mocked(generateStructured).mock;
    expect(calls.calls.map((c) => c[0].task)).toEqual(['text', 'text_nosteps']);
    expect(aiGate).toHaveBeenCalledTimes(2);
    expect(aiGate.mock.calls[1]).toEqual(aiGate.mock.calls[0]);
    expect(aiGate.mock.invocationCallOrder[1]).toBeGreaterThan(calls.invocationCallOrder[0]);
    expect(aiGate.mock.invocationCallOrder[1]).toBeLessThan(calls.invocationCallOrder[1]);
    expect(recordUsage.mock.calls.filter((c) => c[2] === 'parse')).toHaveLength(2);
  });

  it.each([['busy', 429, 'busy'], ['slow', 429, 'slow_down'], ['cap', 402, 'cap_reached']])(
    'text mode: no retry when the gate says %s', async (word, status, error) => {
      aiGate.mockResolvedValueOnce('ok').mockResolvedValueOnce(word);
      const res = await draftPost(req({ mode: 'text', value: 'Chicken tacos toolong\n1 lb chicken thighs' }));
      expect(res.status).toBe(status);
      expect(await res.json()).toEqual({ error });
      expect(generateStructured).toHaveBeenCalledTimes(1);
      // The first call still cost money.
      expect(recordUsage.mock.calls.filter((c) => c[2] === 'parse')).toHaveLength(1);
    },
  );

  it('the pasted-text prompt asks for steps; the retry and the other calls never do', async () => {
    await draftPost(req({ mode: 'text', value: 'Chicken tacos toolong\n1 lb chicken thighs' }));
    const [first, second] = vi.mocked(generateStructured).mock.calls.map((c) => c[0].system);
    expect(first).toContain('the cooking steps as steps');
    expect(first).not.toContain('Never include cooking steps');
    expect(second).toContain('Never include cooking steps');
    vi.mocked(generateStructured).mockClear();
    await draftFromOption(option, familyOfFive);
    expect(vi.mocked(generateStructured).mock.calls[0][0].system).toContain('Never include cooking steps.');
  });

  it('draftFromText without a gate does not retry', async () => {
    await expect(draftFromText('Chicken tacos toolong\n1 lb chicken', familyOfFive)).rejects.toThrow('unreadable');
  });
});
