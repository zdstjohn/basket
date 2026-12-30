import type { Role } from './types';

/**
 * Is this store product the food on the list? Two questions, both answered from what the store itself says:
 * does its name say the food (`saysFood`), and is it shelved where that food is sold (`fitsFood`)?
 * "Pennzoil Carbon Neutral Motor Oil" says "neutral oil", and tuna "in Extra Virgin Olive Oil" says "olive oil".
 */

/** Recipe names a store does not use, and what the store calls the same food. */
const STORE_NAMES: Record<string, string> = {
  'neutral oil': 'vegetable oil',
  'purple onion': 'red onion', 'purple onions': 'red onions',
  scallion: 'green onions', scallions: 'green onions',
  chillies: 'chile peppers', chilies: 'chile peppers', chiles: 'chile peppers',
  fettuccini: 'fettuccine',
  'almond meal': 'almond flour',
  'bowtie pasta': 'farfalle pasta', 'bow tie pasta': 'farfalle pasta',
};

/** A recipe's "cooked white rice" is cooked at home: the store sells the dry kind, never a pouch of the other. */
const COOKED_AT_HOME = /^cooked\s+(?=.*\b(?:rice|quinoa|pasta|noodles|couscous|lentils)$)/i;

/** What to call this food at the store: its own name unless stores call it something else. */
export const storeFoodName = (canonical: string): string =>
  STORE_NAMES[canonical.trim().toLowerCase()] ?? canonical.replace(COOKED_AT_HOME, '');

/** Lower case with the accents off: "Jalapeño" and "Jalapeno" are one word. */
const fold = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const words = (s: string): string[] => fold(s).split(/[^a-z0-9]+/).filter(Boolean);

/** A word as itself, without a plural "s" or "es", and "leaves" as "leaf". */
const forms = (w: string): string[] => [
  w,
  ...(w.endsWith('s') ? [w.slice(0, -1)] : []),
  ...(w.endsWith('es') ? [w.slice(0, -2)] : []),
  ...(w === 'leaves' ? ['leaf'] : []),
];
const sameWord = (a: string, b: string): boolean => forms(a).some((x) => forms(b).includes(x));

/** Words about size, freshness or cut that a store leaves out of a product's name. */
const UNSAID = new Set(['fresh', 'freshly', 'large', 'medium', 'small', 'ripe', 'dried']);

/** The words of a food that a product must say. */
function neededWords(food: string): string[] {
  const all = words(food);
  const need = all.filter((w) => {
    if (UNSAID.has(w)) return false;
    if (w === 'leaf' || w === 'leaves') return all.includes('bay'); // "bay" alone is also a seasoning
    if (w === 'clove' || w === 'cloves') return !all.includes('garlic');
    return true;
  });
  return need.length > 0 ? need : all;
}

/** The part of a product's name that says what it is: "Tuna in Olive Oil" is tuna. */
const INSIDE = /(?<!\b(?:bone|skin|cut|made))\s(?:in|with)\s/i; // not "Bone In Chicken" or "Fresh Cut In Store"
const ownPart = (name: string): string => name.split(INSIDE)[0];

/** The product's name says every word of the food, before any "in ..." or "with ...". */
export function saysFood(name: string, food: string): boolean {
  const have = words(INSIDE.test(food) ? name : ownPart(name));
  // "breadcrumbs" is also "Bread Crumbs".
  const pairs = have.slice(1).map((w, i) => have[i] + w);
  return neededWords(food).every((w) => have.some((h) => sameWord(w, h)) || pairs.some((p) => sameWord(w, p)));
}

/** The store's aisles, in its own words, where each kind of food is sold. */
const AISLES: Partial<Record<Role, RegExp>> = {
  produce: /produce/i,
  dairy: /dairy|deli/i,
  meat: /meat|deli/i,
  fish: /meat|seafood|canned/i,
  frozen: /frozen/i,
  bakery: /bakery|baking|snacks|international/i,
  pantry: /baking|canned|condiment|pasta|grain|international|dairy|beverages|produce/i,
  veg_protein: /canned|pasta|grain|produce|international|dairy/i,
};
/** Aisles of ready meals and treats. A food that is not one of these is not found there. */
const READY = /frozen|snacks|candy|baby/i;
const WINE = /\b(?:wine|beer|sherry|vermouth|brandy|rum|vodka|bourbon|whiskey|marsala|port|sake)\b/i;
/** Pantry foods that stores shelve with the snacks. */
const SNACKABLE = /\b(?:nuts?|almonds?|walnuts?|pecans?|cashews?|peanuts?|pistachios?|pepitas|seeds?|raisins?|cranberries|apricots?|dates|chips?|crackers?|pretzels?|popcorn|marshmallows?)\b/i;
/** Says nothing about the kind of food. */
const NO_AISLE = /^natural & organic$/i;

/** Words that make a product a different food from the one it names, unless the food says them too: garlic salt, pasta sauce. */
const OTHER_FOOD = [
  'sauce', 'soup', 'juice', 'powder', 'salt', 'cracker', 'nugget', 'stuffed', 'breaded', 'dip', 'dressing', 'seed', 'chip',
  'flavored', 'syrup', 'broth', 'stock', 'vinegar', 'noodle', 'cookie', 'sandwich', 'alfredo', 'shaker', 'bologna', 'smoothie',
  'jerky', 'pistachio', 'cereal', 'candy', 'butter', 'bread', 'tea', 'soda', 'relish', 'jelly', 'jam', 'pickled',
];
/** Said of the real thing as well: a "Shaker" of oregano is oregano. */
const SPICE_JAR = new Set(['shaker', 'powder']);

/** False when the product is shelved with other kinds of food, or its name says it is something made from this one. */
export function fitsFood(product: { name: string; categories?: string[] }, food: string, role: Role | undefined): boolean {
  const said = words(food);
  const snack = SNACKABLE.test(food);
  const spice = role === 'pantry';
  const name = words(ownPart(product.name).split(',')[0]);
  const other = OTHER_FOOD.some(
    (o) => !(spice && SPICE_JAR.has(o)) && !(o === 'dressing' && said.includes('seasoning')) && name.some((w) => sameWord(w, o)) && !said.some((w) => w.startsWith(o)),
  );
  if (other) return false;

  const aisles = (product.categories ?? []).filter((c) => !NO_AISLE.test(c));
  if (aisles.length === 0 || !role) return true;
  if (WINE.test(food)) return aisles.some((a) => /beverage|baking|condiment/i.test(a));
  // A dried herb is in a jar with the spices, whatever kind the recipe called it.
  if (said.includes('dried')) return aisles.some((a) => /baking/i.test(a)) || name.includes('dried');
  if (snack && aisles.some((a) => /snacks/i.test(a))) return true;
  const usual = AISLES[role];
  if (!usual) return true;
  if (role !== 'frozen' && !said.includes('frozen') && aisles.some((a) => READY.test(a)) && !(role === 'bakery' && aisles.some((a) => /snacks|bakery/i.test(a)))) {
    // Frozen fish and meat are still fish and meat.
    if (!((role === 'fish' || role === 'meat') && aisles.some((a) => /meat|seafood/i.test(a)))) return false;
  }
  return aisles.some((a) => usual.test(a));
}
