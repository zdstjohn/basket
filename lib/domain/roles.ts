import { matchFood } from './families';
import type { Role } from './types';
import { words } from './words';

// A typed ingredient's likely type, read from its name by plain word matching (whole words, singular or plural).
// Only a guess for a row whose Type nobody picked: it stays editable. A miss on meat is the costly mistake (a meat
// dish called vegetarian), so meat wins unless a word says that very meat is not meat ("vegan sausage", "beef-style
// crumbles"); container and form words ("sauce", "salad", "broth", "can") say nothing about what is inside, so a
// name with only those stays Other (null) rather than getting a confident non-meat type.

/** Words that make the meat they come before meat-free, unless "and", "with" or "or" sits between ("chicken and tofu"). */
const MEAT_FREE = [
  'vegan', 'vegetarian', 'veggie', 'meatless', 'plant based', 'impossible', 'beyond', 'tofu', 'tempeh', 'seitan', 'tvp',
];
const JOINS = new Set(['and', 'with', 'or', 'plus']);

const MEAT = [
  'meat', 'chicken', 'beef', 'pork', 'bacon', 'ham', 'sausage', 'turkey', 'lamb', 'mutton', 'veal', 'venison',
  'duck', 'goose', 'steak', 'brisket', 'rib', 'mince', 'meatball', 'meatloaf', 'prosciutto', 'pancetta',
  'pepperoni', 'salami', 'chorizo', 'bratwurst', 'kielbasa', 'hot dog', 'frankfurter', 'jerky', 'lard', 'bison',
  'rabbit', 'quail', 'liver', 'oxtail', 'pastrami', 'corned beef', 'carnitas', 'guanciale', 'andouille',
  'drumstick', 'wing', 'tenderloin', 'sirloin', 'chuck', 'loin', 'cutlet', 'bone broth', 'bolognese', 'burger',
  'hamburger', 'patty', 'corn dog',
];
/** Bread for meat, not meat. */
const NOT_MEAT = ['hamburger bun', 'burger bun', 'hot dog bun', 'hamburger roll', 'hot dog roll'];
/** Cut words a vegetable can be cut into: "celery ribs", "cauliflower steak". Only these lose to a produce word before them. */
const CUTS = new Set(['rib', 'steak', 'wing', 'cutlet']);
/** The vegetables that really are cut into ribs or steaks; never garlic, herbs, citrus or fruit ("honey garlic ribs" is meat). */
const CUT_VEG_WORDS = [
  'celery', 'cauliflower', 'cabbage', 'eggplant', 'portobello', 'mushroom', 'broccoli', 'squash', 'zucchini', 'sweet potato',
];
/** Processed soy meats: "soy chorizo" is meat-free, "soy chicken" or "honey soy chicken" is not. */
const SOY_MEATS = new Set(['chorizo', 'sausage', 'crumble', 'crumbles']);
/** Meat shapes a bean or lentil is made into: "black bean burgers". */
const SHAPES = new Set(['burger', 'patty', 'meatball']);

const VEG_PROTEIN = [
  'bean', 'chickpea', 'garbanzo', 'lentil', 'edamame', 'tofu', 'tempeh', 'seitan', 'tvp', 'split pea',
  'black eyed pea', 'cannellini', 'pinto', 'borlotti',
];
// Beans that are a vegetable, not a protein.
const NOT_VEG_PROTEIN = ['green bean', 'string bean', 'vanilla bean', 'coffee bean', 'jelly bean', 'cocoa bean', 'bean sprout'];

const DAIRY_EXTRA = ['egg'];

const PRODUCE = [
  'eggplant', 'onion', 'shallot', 'scallion', 'leek', 'garlic', 'ginger', 'carrot', 'celery', 'potato',
  'sweet potato', 'yam', 'tomato', 'lettuce', 'spinach', 'kale', 'chard', 'arugula', 'cabbage', 'broccoli',
  'cauliflower', 'zucchini', 'squash', 'pumpkin', 'cucumber', 'bell pepper', 'jalapeno', 'jalapeño', 'chile',
  'mushroom', 'portobello', 'corn', 'pea', 'green bean', 'string bean', 'asparagus', 'beet', 'radish', 'turnip',
  'parsnip', 'avocado', 'lemon', 'lime', 'orange', 'apple', 'banana', 'berry', 'strawberry', 'blueberry',
  'raspberry', 'grape', 'pear', 'peach', 'mango', 'pineapple', 'cilantro', 'parsley', 'basil', 'mint', 'dill',
  'thyme', 'rosemary', 'sage', 'herb', 'sprout', 'okra', 'fennel', 'bok choy', 'greens',
];

const PANTRY = [
  'flour', 'sugar', 'salt', 'pepper', 'oil', 'vinegar', 'rice', 'pasta', 'noodle', 'spaghetti', 'macaroni',
  'vegetable broth', 'vegetable stock', 'bouillon', 'spice', 'cumin', 'paprika', 'oregano', 'cinnamon', 'honey',
  'syrup', 'peanut butter', 'nut butter', 'coconut milk', 'oat', 'quinoa', 'couscous', 'cracker', 'cereal',
  'baking soda', 'baking powder', 'yeast', 'vanilla', 'cocoa', 'chocolate', 'nut', 'almond', 'walnut', 'pecan',
  'cashew', 'peanut', 'seed', 'raisin', 'ketchup', 'mustard', 'mayonnaise', 'salsa', 'soy sauce', 'tortilla chip',
  'chip', 'cornstarch', 'breadcrumb', 'panko',
];

const phrases = (list: readonly string[]): string[][] => list.map(words).filter((p) => p.length > 0);
const MEAT_P = phrases(MEAT);
const NOT_MEAT_P = phrases(NOT_MEAT);
const MEAT_FREE_P = phrases(MEAT_FREE);
const VEG_PROTEIN_P = phrases(VEG_PROTEIN);
const PRODUCE_P = phrases(PRODUCE);
const CUT_VEG = phrases(CUT_VEG_WORDS);

/** Start positions where `phrase` sits in `tokens`, none of its words blanked. */
function at(tokens: string[], phrase: string[], blank: boolean[] = []): number[] {
  const out: number[] = [];
  for (let i = 0; i + phrase.length <= tokens.length; i++) {
    if (phrase.every((w, k) => tokens[i + k] === w && !blank[i + k])) out.push(i);
  }
  return out;
}
const has = (tokens: string[], list: readonly string[]): boolean => phrases(list).some((p) => at(tokens, p).length > 0);
/** A phrase from `list` ends right at position `end` (exclusive). */
const endsAt = (tokens: string[], list: string[][], end: number): boolean =>
  list.some((p) => end - p.length >= 0 && p.every((w, k) => tokens[end - p.length + k] === w));

/** A meat-free word before position `i` with no "and"/"with"/"or" between it and `i`. */
function meatFreeBefore(tokens: string[], i: number): boolean {
  for (let k = i - 1; k >= 0; k--) {
    if (JOINS.has(tokens[k])) return false;
    if (endsAt(tokens, MEAT_FREE_P, k + 1)) return true;
  }
  return false;
}

type MeatRead = 'meat' | 'meat_free' | 'none';

/** Whether the name has meat in it, meat that a word marks as meat-free, or no meat word at all. */
function readMeat(tokens: string[]): MeatRead {
  const blank = tokens.map(() => false);
  for (const p of NOT_MEAT_P) for (const s of at(tokens, p)) for (let k = 0; k < p.length; k++) blank[s + k] = true;
  let free = false;
  for (const p of MEAT_P) {
    for (const s of at(tokens, p, blank)) {
      const e = s + p.length;
      const word = p.join(' ');
      // "celery ribs", "cauliflower steak": a vegetable cut, not meat.
      if (CUTS.has(word) && endsAt(tokens, CUT_VEG, s)) continue;
      const madeFree =
        meatFreeBefore(tokens, s) ||
        (tokens[s - 1] === 'soy' && SOY_MEATS.has(word)) || // "soy chorizo", not "soy chicken"
        tokens[e] === 'style' || // "beef-style crumbles", not "southern-style chicken"
        (SHAPES.has(word) && endsAt(tokens, VEG_PROTEIN_P, s)); // "black bean burgers"
      if (!madeFree) return 'meat';
      free = true;
    }
  }
  return free ? 'meat_free' : 'none';
}

/** The fish family as a real member, not an "often has" prepared food. */
const isMember = (family: string, name: string): boolean => {
  const hit = matchFood(family, name);
  return hit !== null && !hit.often;
};

/** The likely type of a typed ingredient, or null when nothing in its name says. */
export function guessRole(name: string): Role | null {
  const tokens = words(name);
  if (tokens.length === 0) return null;
  const meat = readMeat(tokens);
  if (meat === 'meat') return 'meat';
  if (isMember('fish', name) || isMember('shellfish', name)) {
    // "vegan fish sauce"; otherwise fish.
    const fishAt = tokens.findIndex((_, i) => isMember('fish', tokens[i]) || isMember('shellfish', tokens[i]));
    return fishAt > 0 && meatFreeBefore(tokens, fishAt) ? 'veg_protein' : 'fish';
  }
  if (meat === 'meat_free') return 'veg_protein';
  if (has(tokens, NOT_VEG_PROTEIN)) return 'produce';
  if (has(tokens, VEG_PROTEIN)) return 'veg_protein';
  if (isMember('milk', name) || has(tokens, DAIRY_EXTRA)) return 'dairy';
  if (has(tokens, PRODUCE)) return 'produce';
  if (has(tokens, PANTRY)) return 'pantry';
  return null;
}
