import { beforeEach, describe, expect, it, vi } from 'vitest';
import { claimsFrom } from '../helpers/claims';
import { tacos } from '@/lib/fixtures/tacos';
import { familyOfFive } from '@/lib/fixtures/household';
import type { RecipeDraft } from '@/lib/ai/schemas';
import type { IngredientLine } from '@/lib/domain/types';
import type { RecipeOption } from '@/lib/recipes/search/provider';
import type { Lead } from '@/lib/recipes/search/spoonacular';

const aiGate = vi.fn();
const recordUsage = vi.fn();
const popularMains = vi.fn();
const tasteMains = vi.fn();
const fetchRecipePageAt = vi.fn();
const draftFromOption = vi.fn();

vi.mock('@/lib/db/server', () => {
  const getUser = async () => ({ data: { user: { id: 'u1' } } });
  return { createServerClient: async () => ({ auth: { getUser, getClaims: claimsFrom(getUser) } }) };
});
vi.mock('@/lib/db/queries/household', () => ({
  getMyHousehold: async () => ({ id: 'h1', week_start: 'sun', time_zone: 'America/Los_Angeles' }),
  listPeople: async () => familyOfFive.map((p) => (p.id === 'son' ? { ...p, allergies: ['tree nuts'] } : p)),
}));
vi.mock('@/lib/db/queries/meals', () => ({ listMealsBySource: async () => [] }));
vi.mock('@/lib/ai/usage', async (orig) => ({
  ...(await orig<typeof import('@/lib/ai/usage')>()),
  aiGate: (...a: unknown[]) => aiGate(...a),
  recordUsage: (...a: unknown[]) => recordUsage(...a),
}));
vi.mock('@/lib/ai/recipes', async (orig) => ({
  ...(await orig<typeof import('@/lib/ai/recipes')>()),
  draftFromOption: (...a: unknown[]) => draftFromOption(...a),
}));
vi.mock('@/lib/recipes/search/spoonacular', async (orig) => ({
  ...(await orig<typeof import('@/lib/recipes/search/spoonacular')>()),
  popularMains: (...a: unknown[]) => popularMains(...a),
  tasteMains: (...a: unknown[]) => tasteMains(...a),
}));
vi.mock('@/lib/recipes/import-url', async (orig) => ({
  ...(await orig<typeof import('@/lib/recipes/import-url')>()),
  fetchRecipePageAt: (...a: unknown[]) => fetchRecipePageAt(...a),
}));

import { POST } from '@/app/api/plan/new-recipes/route';
import { UnreadableError } from '@/lib/ai/recipes';
import { SourceLimitError } from '@/lib/recipes/search/provider';

const NAMES = ['Apple', 'Barley', 'Carrot', 'Daikon', 'Endive', 'Fennel', 'Ginger', 'Hominy', 'Iceberg', 'Jicama'];
const lead = (n: string): Lead => ({
  title: `${n} bake`, image: 'https://img.example.test/a.jpg', url: `https://www.budgetbytes.com/${n.toLowerCase()}`,
  ingredients: ['1 lb chicken thighs', '1 cup rice', '1 onion'],
});
const PAGE = `<script type="application/ld+json">${JSON.stringify({
  '@type': 'Recipe', name: 'Own page', recipeIngredient: ['1 lb chicken thighs', '1 cup rice', '1 onion'],
  recipeInstructions: ['Cook it.'], totalTime: 'PT30M', image: 'https://www.budgetbytes.com/x.jpg',
})}</script>`;
const drafted = (o: RecipeOption, more: IngredientLine[] = []): RecipeDraft => ({
  name: o.title, baseServings: 4, ingredients: [...tacos.ingredients, ...more], vegSwap: null, sourceUrl: o.url, photo: null,
  steps: [], totalMinutes: 30, method: null, makeAhead: false, rating: null, ratingCount: null, likes: null, personChanges: [],
} as unknown as RecipeDraft);
type Options = { onUsage?: (e: unknown) => void };
const usage = { kind: 'parse', model: 'm', inputTokens: 1, outputTokens: 1 };

const ask = (body: object = {}) =>
  POST(new Request('http://x.test/api/plan/new-recipes', { method: 'POST', body: JSON.stringify({ cuisines: [], want: 2, stream: true, ...body }) }));
const names = async (res: Response) =>
  (await res.text()).split('\n').filter(Boolean).map((l) => (JSON.parse(l) as { option: RecipeOption; draft: RecipeDraft }).draft.name);
const gates = () => aiGate.mock.calls.map((c) => c[2] as number);
const billed = (kind: string) => recordUsage.mock.calls.filter((c) => c[2] === kind).length;

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.RECIPE_SEARCH_FAKE;
  delete process.env.AI_FAKE;
  delete process.env.BRAVE_SEARCH_API_KEY;
  process.env.SPOONACULAR_API_KEY = 'test-key';
  aiGate.mockReset().mockResolvedValue('ok');
  recordUsage.mockReset().mockResolvedValue(undefined);
  popularMains.mockReset().mockImplementation(async (o: { meter: { spoonacularCalls: number } }) => {
    o.meter.spoonacularCalls++;
    return NAMES.map(lead);
  });
  fetchRecipePageAt.mockReset().mockImplementation(async (url: string) => ({ html: PAGE, finalUrl: url }));
  draftFromOption.mockReset().mockImplementation(async (o: RecipeOption, _p: unknown, opts: Options) => {
    opts.onUsage?.(usage);
    return drafted(o);
  });
  vi.spyOn(console, 'info').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('POST /api/plan/new-recipes with stream', () => {
  it('sends each dinner on its own line, drafting only what is wanted; the spare stays undrafted', async () => {
    const res = await ask();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/x-ndjson');
    expect(await names(res)).toEqual(['Apple bake', 'Barley bake']);
    expect(draftFromOption).toHaveBeenCalledTimes(2);
    expect(gates()).toEqual([5, 2, 2]); // the search's hold, then one for each draft
    expect([billed('search'), billed('parse')]).toEqual([1, 2]);
  });

  it('fill drafts the spare too', async () => {
    expect(await names(await ask({ want: 7, fill: true }))).toHaveLength(8);
  });

  it('the one to spare comes last, however soon it is ready', async () => {
    draftFromOption.mockImplementation(async (o: RecipeOption) => {
      if (!o.title.startsWith('Carrot')) await new Promise((r) => setTimeout(r, 15));
      return drafted(o);
    });
    expect(await names(await ask({ fill: true }))).toEqual(['Apple bake', 'Barley bake', 'Carrot bake']);
  });

  it('a spare found first does not take the place of one still being looked for', async () => {
    fetchRecipePageAt.mockImplementation(async (url: string) => {
      await new Promise((r) => setTimeout(r, url.includes('thai') ? 20 : 1));
      return { html: PAGE, finalUrl: url };
    });
    tasteMains.mockImplementation(async (o: { taste: string }) => NAMES.map((n) => ({ ...lead(n), title: `${o.taste} ${n}`, url: `https://www.budgetbytes.com/${o.taste}-${n}` })));
    const tastes = (res: string) => res.split('\n').filter(Boolean).map((l) => (JSON.parse(l) as { option: RecipeOption }).option.taste);
    expect(tastes(await (await ask({ tastes: ['italian', 'thai'] })).text()).sort()).toEqual(['italian', 'thai']);
    const filled = tastes(await (await ask({ tastes: ['italian', 'thai'], fill: true })).text());
    expect(filled.slice(0, 2).sort()).toEqual(['italian', 'thai']);
    expect(filled).toHaveLength(3);
  });

  it('the first dinner is sent while other pages are still loading and other drafts are out', async () => {
    let open = () => {};
    const slow = new Promise<void>((r) => { open = r; });
    fetchRecipePageAt.mockImplementation(async (url: string) => {
      if (url.endsWith('apple')) await slow;
      return { html: PAGE, finalUrl: url };
    });
    draftFromOption.mockImplementation(async (o: RecipeOption) => {
      if (o.title.startsWith('Barley')) await slow;
      return drafted(o);
    });
    const reader = (await ask({ fill: true })).body!.getReader();
    const first = new TextDecoder().decode((await reader.read()).value);
    expect((JSON.parse(first) as { draft: RecipeDraft }).draft.name).toBe('Carrot bake');
    open();
    let more = 0;
    while (!(await reader.read()).done) more++;
    expect(more).toBe(2);
  });

  it('a draft whose lines hold an allergen never reaches the phone, and the spare takes its place', async () => {
    draftFromOption.mockImplementation(async (o: RecipeOption) =>
      drafted(o, o.title.startsWith('Apple') ? [{ canonical: 'walnuts', amount: 1, unit: 'cup', role: 'pantry', note: null } as unknown as IngredientLine] : []));
    expect(await names(await ask())).toEqual(['Barley bake', 'Carrot bake']);
  });

  it('neither does one with a food left out this week', async () => {
    draftFromOption.mockImplementation(async (o: RecipeOption) =>
      drafted(o, o.title.startsWith('Apple') ? [{ canonical: 'cremini mushrooms', amount: 8, unit: 'oz', role: 'produce', note: null } as unknown as IngredientLine] : []));
    expect(await names(await ask({ avoid: ['mushrooms'] }))).toEqual(['Barley bake', 'Carrot bake']);
  });

  it('a draft that fails gives way to the spare, and what it cost is billed', async () => {
    draftFromOption.mockImplementation(async (o: RecipeOption, _p: unknown, opts: Options) => {
      opts.onUsage?.(usage);
      if (o.title.startsWith('Apple')) throw new UnreadableError();
      return drafted(o);
    });
    expect(await names(await ask())).toEqual(['Barley bake', 'Carrot bake']);
    expect(billed('parse')).toBe(3);
  });

  it('over the cap part way: no more drafts, and what is ready is sent', async () => {
    aiGate.mockResolvedValueOnce('ok').mockResolvedValueOnce('ok').mockResolvedValue('cap');
    expect(await names(await ask())).toEqual(['Apple bake']);
    expect(draftFromOption).toHaveBeenCalledTimes(1);
    expect(gates()).toHaveLength(3); // the spare does not ask again
  });

  it('refused at the start, out of points and a failed search keep their statuses', async () => {
    aiGate.mockResolvedValueOnce('cap');
    expect((await ask()).status).toBe(402);
    popularMains.mockRejectedValueOnce(new SourceLimitError());
    expect((await ask()).status).toBe(429);
    popularMains.mockRejectedValueOnce(new Error('down'));
    expect((await ask()).status).toBe(502);
  });

  it('nothing found is an answer with no lines', async () => {
    popularMains.mockResolvedValue([]);
    const res = await ask();
    expect([res.status, await res.text()]).toEqual([200, '']);
  });

  it('the phone hangs up: nothing more is started, and what ran is billed', async () => {
    let open = () => {};
    const slow = new Promise<void>((r) => { open = r; });
    draftFromOption.mockImplementation(async (o: RecipeOption, _p: unknown, opts: Options) => {
      if (!o.title.startsWith('Apple')) await slow;
      opts.onUsage?.(usage);
      if (o.title.startsWith('Barley')) throw new UnreadableError();
      return drafted(o);
    });
    await (await ask()).body!.cancel();
    open();
    await vi.waitFor(() => expect(billed('parse')).toBe(2));
    await new Promise((r) => setTimeout(r, 10));
    expect(draftFromOption).toHaveBeenCalledTimes(2); // not the spare
  });

  it('logs how long it took, and nothing about the recipes or the people', async () => {
    await (await ask()).text();
    const line = vi.mocked(console.info).mock.calls.find((c) => c[0] === 'new recipes timing')![1] as string;
    expect(Object.keys(JSON.parse(line) as object)).toEqual(['want', 'found', 'drafted', 'searchMs', 'firstMs', 'totalMs']);
  });
});
