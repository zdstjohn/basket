import { matchFood } from './families';
import type { Role } from './types';
import { words } from './words';

// A typed ingredient's likely type, read from its name by plain word matching (whole words, singular or plural).
// Only a guess for a row whose Type nobody picked: it stays editable. The order matters: a meat-free word wins over
// a meat word ("vegan sausage"), meat and fish win over the rest ("chicken broth" is not vegetarian), and the milk
// family's own exceptions keep "peanut butter" and "coconut milk" out of dairy.

const MEAT_FREE = ['vegan', 'vegetarian', 'veggie', 'meatless', 'plant based', 'impossible', 'beyond', 'tofu', 'tempeh', 'seitan', 'tvp'];

const VEG_PROTEIN = [
  'bean', 'chickpea', 'garbanzo', 'lentil', 'edamame', 'tofu', 'tempeh', 'seitan', 'split pea', 'black eyed pea',
  'cannellini', 'pinto', 'borlotti',
];
// Beans that are a vegetable, not a protein.
const NOT_VEG_PROTEIN = ['green bean', 'string bean', 'vanilla bean', 'coffee bean', 'jelly bean', 'cocoa bean', 'bean sprout'];

const MEAT = [
  'meat', 'chicken', 'beef', 'pork', 'bacon', 'ham', 'sausage', 'turkey', 'lamb', 'mutton', 'veal', 'venison',
  'duck', 'goose', 'steak', 'brisket', 'rib', 'mince', 'meatball', 'meatloaf', 'prosciutto', 'pancetta',
  'pepperoni', 'salami', 'chorizo', 'bratwurst', 'kielbasa', 'hot dog', 'frankfurter', 'jerky', 'lard', 'bison',
  'rabbit', 'quail', 'liver', 'oxtail', 'pastrami', 'corned beef', 'carnitas', 'guanciale', 'andouille',
  'drumstick', 'wing', 'tenderloin', 'sirloin', 'chuck', 'loin', 'cutlet',
];

const DAIRY_EXTRA = ['egg'];

const PRODUCE = [
  'eggplant', 'onion', 'shallot', 'scallion', 'leek', 'garlic', 'ginger', 'carrot', 'celery', 'potato',
  'sweet potato', 'yam', 'tomato', 'lettuce', 'spinach', 'kale', 'chard', 'arugula', 'cabbage', 'broccoli',
  'cauliflower', 'zucchini', 'squash', 'pumpkin', 'cucumber', 'bell pepper', 'jalapeno', 'jalapeño', 'chile',
  'mushroom', 'corn', 'pea', 'green bean', 'string bean', 'asparagus', 'beet', 'radish', 'turnip', 'parsnip',
  'avocado', 'lemon', 'lime', 'orange', 'apple', 'banana', 'berry', 'strawberry', 'blueberry', 'raspberry',
  'grape', 'pear', 'peach', 'mango', 'pineapple', 'cilantro', 'parsley', 'basil', 'mint', 'dill', 'thyme',
  'rosemary', 'sage', 'herb', 'sprout', 'okra', 'fennel', 'bok choy', 'salad', 'greens',
];

const PANTRY = [
  'flour', 'sugar', 'salt', 'pepper', 'oil', 'vinegar', 'rice', 'pasta', 'noodle', 'spaghetti', 'macaroni',
  'broth', 'stock', 'bouillon', 'sauce', 'paste', 'spice', 'cumin', 'paprika', 'oregano', 'cinnamon', 'honey',
  'syrup', 'peanut butter', 'nut butter', 'coconut milk', 'oat', 'quinoa', 'couscous', 'cracker', 'cereal',
  'baking soda', 'baking powder', 'yeast', 'vanilla', 'cocoa', 'chocolate', 'nut', 'almond', 'walnut', 'pecan',
  'cashew', 'peanut', 'seed', 'raisin', 'can', 'canned', 'jar', 'ketchup', 'mustard', 'mayonnaise', 'salsa',
  'soy sauce', 'tortilla chip', 'chip', 'cornstarch', 'breadcrumb', 'panko',
];

const has = (tokens: string[], list: readonly string[]): boolean =>
  list.some((phrase) => {
    const p = words(phrase);
    if (p.length === 0) return false;
    for (let i = 0; i + p.length <= tokens.length; i++) if (p.every((w, k) => tokens[i + k] === w)) return true;
    return false;
  });

/** The family match as a real member, not an "often has" prepared food. */
const isMember = (family: string, name: string): boolean => {
  const hit = matchFood(family, name);
  return hit !== null && !hit.often;
};

/** The likely type of a typed ingredient, or null when nothing in its name says. */
export function guessRole(name: string): Role | null {
  const tokens = words(name);
  if (tokens.length === 0) return null;
  if (has(tokens, MEAT_FREE)) return 'veg_protein';
  if (has(tokens, MEAT)) return 'meat';
  if (isMember('fish', name) || isMember('shellfish', name)) return 'fish';
  if (has(tokens, NOT_VEG_PROTEIN)) return 'produce';
  if (has(tokens, VEG_PROTEIN)) return 'veg_protein';
  if (isMember('milk', name) || has(tokens, DAIRY_EXTRA)) return 'dairy';
  if (has(tokens, PRODUCE)) return 'produce';
  if (has(tokens, PANTRY)) return 'pantry';
  return null;
}
