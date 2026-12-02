import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Person } from '@/lib/domain/types';
import type { RecipeOption } from '@/lib/recipes/search/provider';

// No model is called: generateStructured is answered by hand, as a model that lost the food name would answer.
vi.mock('@/lib/ai/provider', async (orig) => {
  const m = await orig<typeof import('@/lib/ai/provider')>();
  return { ...m, generateStructured: vi.fn() };
});
vi.mock('@/lib/recipes/search', () => ({ searchRecipes: async () => ({ options: [], source: 'sites', fellBack: false }) }));

import { generateStructured, UnreadableError } from '@/lib/ai/provider';
import { draftFromOption, draftFromText } from '@/lib/ai/recipes';
import { extractRecipeJsonLd } from '@/lib/recipes/jsonld';

const ask = vi.mocked(generateStructured);
const line = (canonical: string, over: Record<string, unknown> = {}) => ({ canonical, amount: 125, unit: 'gr', role: 'meat', ...over });
const answer = (ingredients: unknown[], extra: Record<string, unknown> = {}) =>
  ask.mockResolvedValueOnce({ object: { ingredients, vegSwap: null, ...extra } } as never);

const meatEaters: Person[] = []; // no one to swap for: only the lines are read
const option: RecipeOption = {
  source: 'sites', url: 'https://www.example.test/minestrone', site: 'Example', title: 'Minestrone Soup',
  image: 'https://images.example.test/m.jpg', rating: null, ratingCount: null, likes: null, totalMinutes: 40,
  servings: 4, ingredients: ['125 g pancetta (or bacon), cut into strips'], structured: null, steps: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  ask.mockResolvedValue({ object: { vegSwap: null } } as never); // a swap call, if one is made, finds nothing
});

describe('a model that returns the cut instruction as the food', () => {
  it('never lets "into strips" through as a food (recipe link, JSON-LD lines)', async () => {
    const html = `<script type="application/ld+json">${JSON.stringify({
      '@type': 'Recipe', name: 'Minestrone Soup', recipeYield: '4',
      recipeIngredient: ['125 g pancetta (or bacon), cut into strips', '2 carrots, cut into matchsticks'],
    })}</script>`;
    expect(extractRecipeJsonLd(html)?.ingredients).toHaveLength(2);
    answer([line('into strips'), line('carrots', { amount: 2, unit: 'each', role: 'produce' }), line('tomatoes into 8ths', { unit: 'large' })]);
    const d = await draftFromOption({ ...option, ingredients: extractRecipeJsonLd(html)!.ingredients }, meatEaters);
    expect(d.ingredients.map((l) => l.canonical)).toEqual(['carrots', 'tomatoes']);
  });

  it('cleans a pasted recipe the same way, and the prompt tells the model the food is never the cut', async () => {
    ask.mockResolvedValueOnce({
      object: {
        name: 'Minestrone', baseServings: 4, steps: null, totalMinutes: null, vegSwap: null,
        ingredients: [line('some parmesan to serve', { unit: 'servings', role: 'dairy' }), line('thinly sliced')],
      },
    } as never);
    const d = await draftFromText('Minestrone\n125 g pancetta, cut into strips', meatEaters);
    expect(d.ingredients.map((l) => l.canonical)).toEqual(['parmesan']);
    expect(String(ask.mock.calls[0][0].system)).toMatch(/never how it is cut or served/);
  });

  it('a recipe left with no food at all is unreadable, not saved', async () => {
    answer([line('into strips'), line('cut into cubes')]);
    await expect(draftFromOption(option, meatEaters)).rejects.toBeInstanceOf(UnreadableError);
  });

  it('keeps a structured (search) line\'s food and drops one that is only prep', async () => {
    const d = await draftFromOption(
      { ...option, structured: [line('bacon, cut into strips (or pancetta)'), line('into strips')] as never },
      meatEaters,
    );
    expect(d.ingredients.map((l) => l.canonical)).toEqual(['bacon (or pancetta)']);
    expect(ask.mock.calls.every(([a]) => a.task !== 'lines')).toBe(true); // the lines were read in code, not by the model
  });
});
