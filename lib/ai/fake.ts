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

/**
 * Deterministic stand-in for reading a recipe card: a tiny image is too blurry, bytes that contain "broken" yield invalid
 * output, and any other photo is Grandma's lentil shepherd's pie, with one amount to pick and one smudged line to type.
 */
export function fakeCard(photos: string[]): unknown {
  const pages = photos.map((p) => Buffer.from(p, 'base64'));
  if (pages.some((b) => b.toString('latin1').includes('broken'))) return { nonsense: true };
  const line = (text: string, canonical: string, amount: number | null, unit: string, role: string, top: number, more: object = {}) => ({
    text, canonical, amount, unit, role, page: 1, box: [100, top, 500, top + 70], prep: null, sure: true, question: null, choices: [], ...more,
  });
  const step = (text: string) => ({ text, page: pages.length, box: null, sure: true, question: null });
  return {
    pages: pages.map((b, i) => ({ page: i + 1, problem: b.length < FAKE_NOT_FOOD_BELOW_BYTES ? 'blurry' : 'none' })),
    name: 'Lentil shepherd’s pie', from: 'Grandma', note: 'Serve with a green salad. Dad’s favorite!',
    servings: 6, servingsWritten: false, totalMinutes: 70, vegSwap: null,
    ingredients: [
      line('2 c. brown lentils', 'brown lentils', 2, 'cup', 'veg_protein', 250),
      line('1 lg. onion, chopped', 'yellow onion', 1, 'each', 'produce', 325, { prep: 'chopped' }),
      line('3 carrots', 'carrots', 3, 'each', 'produce', 400),
      line('2 T. tomato paste', 'tomato paste', 2, 'T', 'pantry', 475),
      line('1 t. thyme', 'thyme', 1, 't', 'pantry', 550, {
        sure: false, question: 'Is this a teaspoon or a tablespoon?', choices: [{ amount: 1, unit: 'tsp' }, { amount: 1, unit: 'tbsp' }],
      }),
      line('2 lbs. potatoes', 'potatoes', 2, 'lb', 'produce', 625),
      line('splash of milk', 'milk', null, '', 'dairy', 700),
      line('1 c. sharp ch', '', 1, 'cup', 'other', 775, { sure: false, question: 'What does the end of this line say?' }),
    ],
    steps: [
      step('Cook lentils till soft, about 25 minutes. Drain.'),
      step('Fry onion and carrots till soft. Stir in paste, thyme and lentils.'),
      step('Boil potatoes. Mash with milk.'),
      step('Spread on top and sprinkle with cheese. Bake at 400° till brown, 30 minutes.'),
    ],
  };
}
