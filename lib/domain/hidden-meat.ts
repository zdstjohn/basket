import { rawWords, singular } from './words';
import { eatsRole } from './portions';
import type { IngredientLine, Meal, Person } from './types';

/*
 * Foods made from meat or fish that a recipe never calls meat or fish: chicken broth is a pantry food, and
 * Worcestershire sauce has anchovies in it. A dinner with one of them is not vegetarian, whatever its other lines are.
 * Plain "broth" or "stock" says nothing about what it is made from, so it is left alone.
 */

interface Hidden {
  /** What it is made from: a pescatarian eats fish. */
  from: 'meat' | 'fish';
  /** What to use in its place. */
  use: string;
}

const MEAT_KINDS = new Set(['chicken', 'beef', 'turkey', 'veal', 'pork', 'ham', 'lamb', 'duck', 'bone', 'meat', 'oxtail']);
const FISH_KINDS = new Set(['fish', 'seafood', 'shrimp', 'lobster', 'clam', 'crab', 'dashi']);
const BROTHS = new Set(['broth', 'stock', 'bouillon', 'consomme', 'demi', 'gravy', 'dripping', 'base']);
/** Said of a version made without the meat: "vegan Worcestershire", "no-chicken broth", "chicken-style seasoning". */
const FREE = new Set(['vegan', 'vegetarian', 'veggie', 'meatless', 'no', 'not', 'mock', 'style', 'flavored', 'plant']);

const FAT = 'vegetable shortening';
const SINGLES: Record<string, Hidden> = {
  worcestershire: { from: 'fish', use: 'vegan Worcestershire' },
  anchovy: { from: 'fish', use: 'capers' },
  dashi: { from: 'fish', use: 'mushroom broth' },
  bonito: { from: 'fish', use: 'dried seaweed' },
  lard: { from: 'meat', use: FAT },
  tallow: { from: 'meat', use: FAT },
  suet: { from: 'meat', use: FAT },
  schmaltz: { from: 'meat', use: FAT },
  gelatin: { from: 'meat', use: 'agar' },
  gelatine: { from: 'meat', use: 'agar' },
};
const PAIRS: [string, string, Hidden][] = [
  ['fish', 'sauce', { from: 'fish', use: 'soy sauce' }],
  ['oyster', 'sauce', { from: 'fish', use: 'mushroom stir-fry sauce' }],
  ['bacon', 'fat', { from: 'meat', use: 'olive oil' }],
  ['bacon', 'grease', { from: 'meat', use: 'olive oil' }],
];
/** "cream of chicken soup". */
const CREAM_OF = /\bcream of (?:chicken|shrimp)\b/i;

/** What a food's name hides, or null: "low-sodium chicken broth" is meat, "vegetable broth" is nothing. */
export function hiddenIn(canonical: string): Hidden | null {
  const w = rawWords(canonical.normalize('NFD').replace(/[\u0300-\u036f]/g, '')).map(singular);
  // "chicken or vegetable stock" can be made vegetarian as it is written.
  if (w.some((x) => FREE.has(x)) || (w.includes('or') && w.some((x) => x === 'vegetable' || x === 'mushroom'))) return null;
  for (const x of w) if (Object.hasOwn(SINGLES, x)) return SINGLES[x];
  for (const [a, b, h] of PAIRS) if (w.some((x, i) => x === a && w[i + 1] === b)) return h;
  if (CREAM_OF.test(canonical)) return { from: /shrimp/i.test(canonical) ? 'fish' : 'meat', use: 'cream of mushroom soup' };
  if (w.some((x) => BROTHS.has(x))) {
    if (w.some((x) => MEAT_KINDS.has(x))) return { from: 'meat', use: w.includes('gravy') ? 'mushroom gravy' : 'vegetable broth' };
    if (w.some((x) => FISH_KINDS.has(x))) return { from: 'fish', use: 'vegetable broth' };
  }
  return null;
}

/** The lines that hide meat or fish; a line already called meat or fish is not hidden. */
export function hiddenLines(ingredients: IngredientLine[]): { canonical: string; hidden: Hidden }[] {
  return ingredients.flatMap((l) => {
    const hidden = l.role === 'meat' || l.role === 'fish' ? null : hiddenIn(l.canonical);
    return hidden ? [{ canonical: l.canonical, hidden }] : [];
  });
}

/**
 * What to use so that everyone at the table can eat what is in the pot, once each and in recipe order:
 * ["vegetable broth", "vegan Worcestershire"]. Empty when nobody minds. `covered` says a person already has a change
 * on that food.
 */
export function potSwaps(meal: Pick<Meal, 'ingredients'>, people: Person[], covered: (p: Person, food: string) => boolean = () => false): string[] {
  const out: string[] = [];
  for (const { canonical, hidden } of hiddenLines(meal.ingredients)) {
    if (!people.some((p) => !eatsRole(p.diet, hidden.from) && !covered(p, canonical))) continue;
    if (!out.includes(hidden.use)) out.push(hidden.use);
  }
  return out;
}

/** "use vegetable broth and vegan Worcestershire", or null. */
export function potWords(foods: string[]): string | null {
  if (foods.length === 0) return null;
  return `use ${foods.length === 1 ? foods[0] : `${foods.slice(0, -1).join(', ')} and ${foods[foods.length - 1]}`}`;
}
