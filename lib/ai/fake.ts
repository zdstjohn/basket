import { tacos } from '@/lib/fixtures/tacos';

/**
 * Fixed prices the fake estimator returns, in cents per base unit, so end-to-end totals are predictable:
 * 1 cent per gram (about $4.54 a pound), 0.1 cent per millilitre (about $3.79 a gallon), 50 cents per item.
 */
export const FAKE_CENTS_PER_BASE = { gram: 1, milliliter: 0.1, each: 50 } as const;

export type AiTask = 'lines' | 'vegswap' | 'text' | 'text_nosteps' | 'estimate' | 'suggest';

/**
 * Deterministic stand-in for the model (AI_FAKE=1). Input containing "broken" yields invalid output; a pasted recipe
 * containing "toolong" is unreadable with its steps (as a recipe past the output limit is), but reads without them.
 */
export function fakeGenerate(task: AiTask, prompt: string): unknown {
  if (prompt.toLowerCase().includes('broken')) return { nonsense: true };
  switch (task) {
    case 'lines':
      return { ingredients: tacos.ingredients, vegSwap: tacos.vegSwap };
    case 'vegswap':
      return { vegSwap: tacos.vegSwap };
    case 'text':
      if (prompt.toLowerCase().includes('toolong')) return { nonsense: true };
      return { ...fakeTextRecipe(prompt), steps: ['Warm the tortillas.', 'Cook the filling 10 minutes.'], totalMinutes: 30 };
    case 'text_nosteps':
      return fakeTextRecipe(prompt);
    case 'estimate': {
      const items = JSON.parse(prompt.slice(prompt.indexOf('['))) as { canonical: string; baseUnit?: string }[];
      const centsFor = (u?: string): number =>
        u === 'gram' ? FAKE_CENTS_PER_BASE.gram : u === 'milliliter' ? FAKE_CENTS_PER_BASE.milliliter : FAKE_CENTS_PER_BASE.each;
      return { prices: items.map((i) => ({ canonical: i.canonical, centsPerBase: centsFor(i.baseUnit) })) };
    }
    case 'suggest': {
      // The first two favorites by the prompt's "- [<id>] <name>" lines, then one new idea.
      const ids = [...prompt.matchAll(/^- \[([^\]\s]+)\] /gm)].map((m) => m[1]).slice(0, 2);
      return {
        ideas: [
          ...ids.map((mealId) => ({ kind: 'favorite', mealId, why: 'A family favorite that fits.' })),
          { kind: 'new', title: 'Sheet-pan chicken fajitas', why: 'Quick, and the kids can build their own.' },
        ],
      };
    }
  }
}

function fakeTextRecipe(prompt: string) {
  return {
    name: prompt.split('\n')[0].trim().slice(0, 120) || tacos.name,
    baseServings: tacos.baseServings,
    ingredients: tacos.ingredients,
    vegSwap: tacos.vegSwap,
  };
}

/** A photo this small (about a hundred bytes) is not a dish to the fake model. */
const FAKE_NOT_FOOD_BELOW_BYTES = 200;

/**
 * Deterministic stand-in for the vision model (AI_FAKE=1). The browser re-encodes every photo, so the answer
 * cannot depend on the picture's exact bytes: any real photo is chicken tacos, a tiny image is not food, and
 * an image whose bytes contain "broken" yields invalid output.
 */
export function fakeIdentify(base64: string): unknown {
  const bytes = Buffer.from(base64, 'base64');
  if (bytes.toString('latin1').includes('broken')) return { nonsense: true };
  if (bytes.length < FAKE_NOT_FOOD_BELOW_BYTES) {
    return { isFood: false, dish: '', searchQuery: '', keyIngredients: [], confidence: 'high' };
  }
  return {
    isFood: true,
    dish: 'Chicken tacos',
    searchQuery: 'chicken tacos',
    keyIngredients: ['chicken', 'corn tortillas', 'onion'],
    confidence: 'high',
  };
}

/**
 * Deterministic stand-in for reading a fridge (AI_FAKE=1): any real photo holds the same foods, two of them unsure, a
 * tiny image holds none, and an image whose bytes contain "broken" yields invalid output.
 */
export function fakeFridge(base64: string): unknown {
  const bytes = Buffer.from(base64, 'base64');
  if (bytes.toString('latin1').includes('broken')) return { nonsense: true };
  if (bytes.length < FAKE_NOT_FOOD_BELOW_BYTES) return { foods: [] };
  return {
    foods: [
      { name: 'spinach', sure: true, couldBe: ['arugula', 'kale'] },
      { name: 'chickpeas', sure: true, couldBe: ['white beans'] },
      { name: 'eggs', sure: true, couldBe: [] },
      { name: 'zucchini', sure: true, couldBe: ['cucumber'] },
      { name: 'peppers', sure: false, couldBe: ['tomatoes'] },
      { name: 'yogurt', sure: false, couldBe: [] },
    ],
  };
}
