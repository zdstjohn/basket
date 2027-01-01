import { parseLine } from '@/lib/cards/card';
import { normFood, type Store } from '@/lib/domain/list';
import type { IngredientLine, Role } from '@/lib/domain/types';

// Things added to the shopping list by hand. Pure: reading what was typed, and what to suggest while typing.

/** What the household is likely to add, with its aisle. Shown while typing, and used to put a typed name in the right aisle. */
const COMMON: Partial<Record<Role, string>> = {
  dairy:
    'milk, eggs, butter, cheddar cheese, shredded cheese, string cheese, cream cheese, sour cream, yogurt, greek yogurt, half and half, heavy cream, cottage cheese, oat milk, almond milk, orange juice',
  produce:
    'bananas, apples, oranges, grapes, strawberries, blueberries, lemons, limes, avocados, lettuce, salad mix, spinach, baby carrots, carrots, celery, cucumbers, tomatoes, onions, garlic, potatoes, bell peppers, broccoli, cilantro',
  bakery: 'bread, sandwich bread, bagels, english muffins, hamburger buns, hot dog buns, flour tortillas, corn tortillas, dinner rolls',
  meat: 'chicken breasts, ground beef, bacon, breakfast sausage, deli turkey, deli ham, hot dogs',
  frozen: 'frozen pizza, frozen vegetables, frozen berries, frozen waffles, ice cream, popsicles, french fries, chicken nuggets, ice',
  pantry:
    'coffee, tea, sugar, flour, cereal, oatmeal, granola bars, crackers, tortilla chips, potato chips, pretzels, popcorn, peanut butter, jam, honey, maple syrup, olive oil, vegetable oil, salt, black pepper, rice, pasta, pasta sauce, canned tomatoes, chicken broth, ketchup, mustard, mayonnaise, salsa, soy sauce, applesauce, sparkling water, bottled water, soda, juice boxes',
  other:
    'paper towels, paper plates, paper napkins, parchment paper, toilet paper, wrapping paper, tissues, aluminum foil, plastic wrap, sandwich bags, freezer bags, trash bags, dish soap, dishwasher detergent, laundry detergent, dryer sheets, sponges, all-purpose cleaner, disinfecting wipes, hand soap, shampoo, conditioner, body wash, toothpaste, toothbrushes, deodorant, diapers, baby wipes, batteries, light bulbs, dog food, cat food, cat litter',
};

const ROLE_OF = new Map<string, Role>(
  Object.entries(COMMON).flatMap(([role, names]) => names.split(', ').map((n) => [n, role as Role] as const)),
);

/** A number stuck to a word is part of the name ("7up", "2% milk"), unless the word is a unit ("12oz cheddar"). */
const STUCK = /^\d+(?:%|[a-z])/i;
/** "milk 1 gallon", "eggs 2": the amount after the name. */
const AMOUNT_LAST = /^(\D+?)[\s,]+(\d[\d./\s]*(?:\s*[a-z.]+)?)$/i;

/** What a thing comes in, which is not part of its name: "2 boxes mac and cheese", "a loaf of bread", "bag of ice". */
const CONTAINER = /^(bag|box|carton|bottle|tub|tube|roll|case|loaf)(?:s|es)?\s+(?:of\s+)?(.+)$/i;
const DOZEN = /^dozens?\s+(?:of\s+)?(.+)$/i;

/** The thing without what it comes in, when a number, "a" or "of" shows that the word is a container ("box cutter" is not). */
function unboxed(text: string): { text: string; unit: string } | null {
  const m = CONTAINER.exec(text.replace(/^loaves\b/i, 'loaf'));
  return m && { text: m[2], unit: m[1].toLowerCase() };
}

const nameOnly = (text: string): IngredientLine | null => {
  const canonical = normFood(text).slice(0, 80).trim();
  return /\p{L}/u.test(canonical) ? { canonical, amount: 1, unit: 'each', role: 'other' } : null;
};

/** What was typed, as one thing to buy: "milk", "2 milk", "milk 1 gallon", "7up". Null when it names nothing. */
export function readAdded(typed: string): IngredientLine | null {
  const text = typed.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  const known = ROLE_OF.get(normFood(text));
  if (known) return { canonical: normFood(text), amount: 1, unit: 'each', role: known };
  const last = AMOUNT_LAST.exec(text);
  const said = (last ? `${last[2]} ${last[1]}` : text).replace(/^an?\s+(?=\p{L})/iu, '1 ').replace(/^(?=[a-z]+ of )/i, '1 ');
  let line = parseLine(said);
  if (line?.unit === 'each' && /^\d/.test(said)) {
    const inside = unboxed(line.canonical);
    const dozen = DOZEN.exec(line.canonical);
    const name = normFood(inside?.text ?? dozen?.[1] ?? '');
    if (name) line = { ...line, canonical: name, unit: inside?.unit ?? 'each', amount: dozen ? line.amount * 12 : line.amount };
  }
  if (STUCK.test(text) && (!line || line.unit === 'each')) line = nameOnly(text);
  line ??= nameOnly(text);
  if (!line || line.amount > 10000) return null;
  return { ...line, role: ROLE_OF.get(line.canonical) ?? line.role };
}

export interface AddIdea {
  canonical: string;
  role: Role;
}

const MAX_IDEAS = 6;

/**
 * Names to offer for what has been typed so far: the household's own foods first, then everyday ones. A name counts when
 * one of its words starts with what was typed; names that start with it come first. What is on the list is left out.
 */
export function addIdeas(typed: string, own: readonly AddIdea[], onList: ReadonlySet<string>): AddIdea[] {
  const q = normFood(typed);
  if (!q) return [];
  const seen = new Set<string>();
  const starts: AddIdea[] = [];
  const inside: AddIdea[] = [];
  for (const idea of [...own, ...[...ROLE_OF].map(([canonical, role]) => ({ canonical, role }))]) {
    const { canonical } = idea;
    if (seen.has(canonical) || onList.has(canonical)) continue;
    seen.add(canonical);
    if (canonical.startsWith(q)) starts.push(idea);
    else if (canonical.includes(` ${q}`)) inside.push(idea);
  }
  return [...starts, ...inside].slice(0, MAX_IDEAS);
}

/** Where an idea is bought and what it costs, when Basket knows: "Fred Meyer, $8.99". */
export interface PricedIdea extends AddIdea {
  store: Store;
  cents: number | null;
}
