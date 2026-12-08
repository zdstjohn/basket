// The weekly basket: common foods looked up at each household's store, to find what is on sale.
// Written by hand. A product counts for a food only when its name has every word of `match` (default: the food)
// and none of the `avoid` words, so "canned black beans" can find "Simple Truth Organic Black Beans"
// and "Milk Chocolate Chips" never stands for milk (P6).
import type { Role } from '@/lib/domain/types';

export interface BasketFood {
  food: string; // lower case, as a list names it; what is stored and shown
  term: string; // what Fred Meyer is searched for
  role: Role;
  match?: string; // the words a product's name must have; default `food` (P6)
  avoid?: string[]; // a product whose name has any of these words is never kept
}

const CORN_AVOID = ['chips', 'flakes', 'starch', 'dog', 'dogs', 'muffin', 'syrup', 'tortillas'];

/** A food searched by its own name. */
const f = (food: string, role: Role, more: Partial<Omit<BasketFood, 'food' | 'role'>> = {}): BasketFood => ({
  food,
  term: food,
  role,
  ...more,
});

export const BASKET: readonly BasketFood[] = [
  // meat
  f('chicken thighs', 'meat'),
  f('chicken breasts', 'meat'),
  f('whole chicken', 'meat'),
  f('chicken drumsticks', 'meat'),
  f('ground beef', 'meat'),
  f('beef chuck roast', 'meat', { term: 'chuck roast', match: 'chuck roast' }),
  f('stew beef', 'meat'),
  f('steak', 'meat', { term: 'sirloin steak', match: 'sirloin' }),
  f('ground turkey', 'meat'),
  f('pork chops', 'meat'),
  f('pork shoulder', 'meat'),
  f('pork tenderloin', 'meat'),
  f('bacon', 'meat', { avoid: ['bits', 'salad', 'dressing', 'crumbles', 'flavored'] }),
  f('italian sausage', 'meat'),
  f('chicken sausage', 'meat'),
  f('ham', 'meat', { avoid: ['sandwich', 'salad'] }),
  // fish
  f('salmon', 'fish', { avoid: ['burger', 'burgers', 'jerky', 'dip'] }),
  f('cod', 'fish'),
  f('tilapia', 'fish'),
  f('shrimp', 'fish'),

  // veg_protein
  f('tofu', 'veg_protein'),
  f('black beans', 'veg_protein', { term: 'canned black beans' }),
  f('kidney beans', 'veg_protein'),
  f('chickpeas', 'veg_protein'),
  f('white beans', 'veg_protein', { term: 'cannellini beans', match: 'cannellini beans' }),
  f('pinto beans', 'veg_protein'),
  f('lentils', 'veg_protein'),

  // produce
  f('onions', 'produce', { term: 'yellow onions' }),
  f('red onions', 'produce'),
  f('garlic', 'produce', { avoid: ['bread', 'powder', 'salt', 'sauce', 'knots', 'toast'] }),
  f('potatoes', 'produce', { term: 'russet potatoes' }),
  f('sweet potatoes', 'produce'),
  f('carrots', 'produce'),
  f('celery', 'produce'),
  f('bell peppers', 'produce'),
  f('broccoli', 'produce'),
  f('broccolini', 'produce'),
  f('cauliflower', 'produce'),
  f('zucchini', 'produce'),
  f('cucumbers', 'produce'),
  f('tomatoes', 'produce', {
    term: 'roma tomatoes',
    avoid: ['diced', 'crushed', 'stewed', 'canned', 'sauce', 'paste', 'soup', 'juice', 'ketchup', 'dried'],
  }),
  f('cherry tomatoes', 'produce'),
  f('spinach', 'produce'),
  f('kale', 'produce'),
  f('romaine lettuce', 'produce', { match: 'romaine' }),
  f('cabbage', 'produce'),
  f('mushrooms', 'produce', { avoid: ['soup', 'sauce', 'gravy'] }),
  f('green beans', 'produce'),
  f('asparagus', 'produce'),
  f('corn', 'produce', { term: 'sweet corn', avoid: [...CORN_AVOID] }),
  f('avocados', 'produce'),
  f('lemons', 'produce', { avoid: ['juice', 'lemonade', 'pepper', 'curd'] }),
  f('limes', 'produce', { avoid: ['juice', 'chips'] }),
  f('cilantro', 'produce'),
  f('parsley', 'produce'),
  f('ginger', 'produce', { avoid: ['ale', 'snaps', 'beer', 'dressing', 'cookies'] }),
  f('jalapenos', 'produce'),
  f('butternut squash', 'produce'),
  f('eggplant', 'produce'),
  f('green onions', 'produce'),
  f('apples', 'produce', { avoid: ['juice', 'sauce', 'chips', 'cider', 'pie'] }),
  f('bananas', 'produce'),
  f('oranges', 'produce', { avoid: ['juice', 'chicken', 'marmalade', 'soda'] }),
  f('grapes', 'produce', { avoid: ['tomatoes', 'jelly', 'jam', 'juice', 'soda', 'nuts'] }),
  f('strawberries', 'produce'),
  f('blueberries', 'produce'),
  f('brussels sprouts', 'produce'),

  // dairy
  f('milk', 'dairy', { avoid: ['chocolate', 'coconut', 'almond', 'oat', 'soy', 'condensed', 'evaporated', 'powdered'] }),
  f('butter', 'dairy', {
    avoid: ['peanut', 'almond', 'apple', 'cookie', 'cookies', 'cracker', 'crackers', 'popcorn', 'spray', 'cups'],
  }),
  f('eggs', 'dairy', { avoid: ['noodles', 'roll', 'rolls', 'nog', 'substitute'] }),
  f('cheddar cheese', 'dairy', { avoid: ['crackers', 'sauce', 'soup', 'puffs', 'popcorn'] }),
  f('shredded cheese', 'dairy', { term: 'shredded mexican cheese', match: 'shredded cheese' }),
  f('mozzarella', 'dairy'),
  f('parmesan', 'dairy'),
  f('feta', 'dairy'),
  f('cream cheese', 'dairy'),
  f('sour cream', 'dairy'),
  f('plain yogurt', 'dairy', { match: 'yogurt' }),
  f('greek yogurt', 'dairy'),
  f('heavy cream', 'dairy'),
  // Labels write "Half & Half", which has no "and" word; "half" alone would also find half-gallon milk and Arnold Palmer.
  f('half and half', 'dairy', { match: 'half', avoid: ['gallon', 'milk', 'tea', 'lemonade', 'pickle', 'pickles', 'sour', 'moon', 'cookie', 'cookies', 'oat', 'almond', 'soy', 'coconut', 'creamer', 'pound', 'baked'] }),
  f('cottage cheese', 'dairy'),

  // bakery
  f('bread', 'bakery', {
    term: 'sandwich bread',
    avoid: ['crumbs', 'garlic', 'banana', 'pudding', 'flour', 'mix', 'stuffing', 'pickles'],
  }),
  f('flour tortillas', 'bakery'),
  f('corn tortillas', 'bakery'),
  f('hamburger buns', 'bakery'),

  // frozen
  f('frozen peas', 'frozen', { match: 'peas' }),
  f('frozen broccoli', 'frozen', { match: 'broccoli' }),
  f('frozen corn', 'frozen', { match: 'corn', avoid: [...CORN_AVOID] }),
  f('frozen berries', 'frozen', { match: 'berries' }),
  f('chicken nuggets', 'frozen'),
  f('frozen pizza', 'frozen', { match: 'pizza' }),

  // pantry
  f('pasta', 'pantry', { term: 'penne pasta' }),
  f('spaghetti', 'pantry'),
  f('rice', 'pantry', {
    term: 'long grain white rice',
    avoid: ['krispies', 'cake', 'cakes', 'pudding', 'noodles', 'vinegar', 'mix'],
  }),
  f('brown rice', 'pantry'),
  f('quinoa', 'pantry'),
  f('canned tomatoes', 'pantry', { term: 'diced tomatoes', match: 'tomatoes' }),
  f('tomato sauce', 'pantry'),
  f('tomato paste', 'pantry'),
  f('chicken broth', 'pantry'),
  f('vegetable broth', 'pantry'),
  f('coconut milk', 'pantry', { avoid: ['beverage'] }),
  f('peanut butter', 'pantry', { avoid: ['cups', 'crackers', 'cookies', 'filled', 'pretzels'] }),
  f('olive oil', 'pantry'),
  f('flour', 'pantry'),
  f('sugar', 'pantry'),
  f('oats', 'pantry', { term: 'rolled oats', match: 'oats' }),
  f('cereal', 'pantry'),
  f('salsa', 'pantry'),
  f('pasta sauce', 'pantry', { term: 'marinara sauce', match: 'sauce' }),
  f('soy sauce', 'pantry'),
  f('canned tuna', 'pantry', { match: 'tuna' }),
  f('canned corn', 'pantry', { match: 'corn', avoid: [...CORN_AVOID] }),
  f('mac and cheese', 'pantry', { match: 'macaroni cheese' }),
  f('crackers', 'pantry'),
  f('tortilla chips', 'pantry'),
  f('applesauce', 'pantry'),
];

const BY_FOOD: ReadonlyMap<string, BasketFood> = new Map(BASKET.map((b) => [b.food, b]));

export function basketEntry(food: string): BasketFood | undefined {
  return BY_FOOD.get(food);
}

/** The basket's role for a food; a food no longer in the basket reads as 'pantry'. */
export function roleOf(food: string): Role {
  return BY_FOOD.get(food)?.role ?? 'pantry';
}
