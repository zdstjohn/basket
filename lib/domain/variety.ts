// A dinner's main protein and kind of cooking, read from its name and ingredient words. Pure.
import type { IngredientLine } from './types';
import { words } from './words';

export type Protein =
  | 'chicken' | 'turkey' | 'beef' | 'pork' | 'lamb' | 'fish' | 'shellfish'
  | 'eggs' | 'tofu' | 'beans' | 'lentils' | 'chickpeas';
export type Cuisine = 'mexican' | 'italian' | 'east_asian' | 'indian' | 'mediterranean' | 'cajun' | 'american';

export const CUISINES: readonly Cuisine[] = ['mexican', 'italian', 'east_asian', 'indian', 'mediterranean', 'cajun', 'american'];

export const PROTEIN_LABEL: Record<Protein, string> = {
  chicken: 'chicken', turkey: 'turkey', beef: 'beef', pork: 'pork', lamb: 'lamb', fish: 'fish',
  shellfish: 'shellfish', eggs: 'eggs', tofu: 'tofu', beans: 'beans', lentils: 'lentils', chickpeas: 'chickpeas',
};

export const CUISINE_LABEL: Record<Cuisine, string> = {
  mexican: 'Mexican', italian: 'Italian', east_asian: 'East Asian', indian: 'Indian',
  mediterranean: 'Mediterranean', cajun: 'Cajun', american: 'American',
};

/** Words without accents ("étouffée" → "etouffee", "jalapeño" → "jalapeno"), singular, as `words` gives them. */
function plainWords(s: string): string[] {
  return words(s.normalize('NFD').replace(/\p{M}/gu, ''));
}

type Phrase = readonly string[];
const phrases = (list: readonly string[]): Phrase[] => list.map(plainWords);

/** Does `phrase` start at word `i`? */
function startsAt(ws: readonly string[], i: number, phrase: Phrase): boolean {
  if (phrase.length === 0 || i + phrase.length > ws.length) return false;
  return phrase.every((w, k) => ws[i + k] === w);
}

const MEAT_WORDS: readonly [Protein, Phrase[]][] = [
  ['chicken', phrases(['chicken'])],
  ['turkey', phrases(['turkey'])],
  ['beef', phrases(['beef', 'steak', 'brisket', 'meatball', 'burger'])],
  ['pork', phrases(['pork', 'sausage', 'bacon', 'ham', 'chorizo', 'carnitas'])],
  ['lamb', phrases(['lamb'])],
  ['fish', phrases(['salmon', 'cod', 'tuna', 'tilapia', 'fish'])],
  ['shellfish', phrases(['shrimp', 'prawn', 'crab', 'scallop', 'clam', 'mussel'])],
];

const PLANT_WORDS: readonly [Protein, Phrase[]][] = [
  ['tofu', phrases(['tofu', 'tempeh'])],
  ['lentils', phrases(['lentil', 'dal'])],
  ['chickpeas', phrases(['chickpea', 'falafel', 'hummus'])],
  ['beans', phrases(['bean'])],
];
const EGG_WORDS: readonly [Protein, Phrase[]][] = [
  ['eggs', phrases(['egg', 'frittata', 'omelet', 'omelette', 'quiche', 'shakshuka'])],
];

/** A protein word followed by one of these is a flavouring, not the protein ("chicken broth", "fish sauce"). */
const NOT_PROTEIN_AFTER = new Set(['broth', 'stock', 'sauce', 'bouillon', 'base']);

/** "green bean", "bean sprout" and "vanilla bean" are not beans. */
function notBeans(ws: readonly string[], i: number): boolean {
  return ws[i - 1] === 'green' || ws[i - 1] === 'vanilla' || ws[i + 1] === 'sprout';
}

/** Every protein a run of words names, in the order the words come. */
function proteinsIn(ws: readonly string[], lists: readonly (readonly [Protein, Phrase[]])[]): Protein[] {
  const found: Protein[] = [];
  for (let i = 0; i < ws.length; i++) {
    for (const [protein, list] of lists) {
      const hit = list.find((p) => startsAt(ws, i, p));
      if (!hit) continue;
      if (NOT_PROTEIN_AFTER.has(ws[i + hit.length])) continue;
      if (protein === 'beans' && notBeans(ws, i)) continue;
      found.push(protein);
      break;
    }
  }
  return found;
}

const MEAT_PROTEINS = new Set(MEAT_WORDS.map(([p]) => p));

export function mainProtein(
  m: { name: string; ingredients: IngredientLine[]; everyoneVegetarian?: boolean },
): Protein | null {
  const veg = m.everyoneVegetarian === true;
  const meatLines = m.ingredients.filter((l) => l.role === 'meat' || l.role === 'fish');
  const meatCounts = !veg && meatLines.length > 0;

  // 1. A word in the name. Plant and egg words always count; meat and fish words only for a meal with meat or fish in it.
  for (const p of proteinsIn(plainWords(m.name), [...MEAT_WORDS, ...PLANT_WORDS, ...EGG_WORDS])) {
    if (!MEAT_PROTEINS.has(p) || meatCounts) return p;
  }
  // 2. A meat or fish line.
  if (!veg) {
    for (const l of meatLines) {
      const p = proteinsIn(plainWords(l.canonical), MEAT_WORDS)[0];
      if (p) return p;
    }
  }
  // 3. A plant line.
  for (const l of m.ingredients) {
    const p = proteinsIn(plainWords(l.canonical), PLANT_WORDS)[0];
    if (p) return p;
  }
  // 4. Eggs, only when there are at least three.
  if (m.ingredients.some((l) => l.amount >= 3 && proteinsIn(plainWords(l.canonical), [['eggs', [['egg']]]]).length > 0)) {
    return 'eggs';
  }
  return null;
}

const NAME_WORDS: readonly [Cuisine, Phrase[]][] = [
  ['mexican', phrases(['taco', 'burrito', 'enchilada', 'quesadilla', 'fajita', 'tortilla', 'salsa', 'carnitas'])],
  ['italian', phrases(['pasta', 'spaghetti', 'lasagna', 'risotto', 'pizza', 'parmesan', 'marinara', 'gnocchi', 'tuscan',
    'pesto', 'alfredo', 'carbonara', 'minestrone'])],
  ['mediterranean', phrases(['ratatouille', 'falafel', 'hummus', 'shawarma', 'greek', 'tzatziki', 'tabbouleh'])],
  ['east_asian', phrases(['stir fry', 'teriyaki', 'ramen', 'lo mein', 'fried rice', 'pad thai', 'kung pao', 'sushi', 'miso',
    'bibimbap'])],
  ['indian', phrases(['curry', 'masala', 'tikka', 'dal', 'biryani', 'korma', 'saag'])],
  ['cajun', phrases(['jambalaya', 'gumbo', 'etouffee', 'cajun', 'creole'])],
  ['american', phrases(['burger', 'meatloaf', 'mac and cheese', 'pot pie', 'sloppy joe', 'chili'])],
];

const INGREDIENT_MARKS: readonly [Cuisine, Phrase[]][] = [
  ['mexican', phrases(['tortilla', 'salsa', 'cumin', 'cilantro', 'lime', 'jalapeno', 'black bean', 'taco seasoning', 'chipotle'])],
  ['italian', phrases(['parmesan', 'mozzarella', 'basil', 'oregano', 'marinara', 'pasta', 'spaghetti', 'penne', 'ricotta'])],
  ['east_asian', phrases(['soy sauce', 'ginger', 'sesame oil', 'rice vinegar', 'hoisin', 'miso', 'gochujang', 'fish sauce'])],
  ['indian', phrases(['garam masala', 'turmeric', 'curry powder', 'naan', 'cardamom', 'ghee'])],
  ['mediterranean', phrases(['feta', 'tahini', 'chickpea', 'olive', 'cucumber', 'pita', 'zaatar', 'sumac'])],
];

function contains(ws: readonly string[], phrase: Phrase): boolean {
  for (let i = 0; i < ws.length; i++) if (startsAt(ws, i, phrase)) return true;
  return false;
}

/** A mark followed by one of these words is not the mark: olive oil is in nearly every recipe, olives are not. */
const NOT_MARK_BEFORE: ReadonlyMap<string, ReadonlySet<string>> = new Map([['olive', new Set(['oil'])]]);

function hasMark(ws: readonly string[], mark: Phrase): boolean {
  const not = NOT_MARK_BEFORE.get(mark[mark.length - 1]);
  for (let i = 0; i < ws.length; i++) {
    if (startsAt(ws, i, mark) && !(not && not.has(ws[i + mark.length]))) return true;
  }
  return false;
}

export function cuisineOf(m: { name: string; ingredients: IngredientLine[] }): Cuisine | null {
  const name = plainWords(m.name);
  for (const [cuisine, list] of NAME_WORDS) {
    if (list.some((p) => contains(name, p))) return cuisine;
  }
  // Ingredients: two different marks, and strictly more than any other cuisine.
  const lines = m.ingredients.map((l) => plainWords(l.canonical));
  const counts = INGREDIENT_MARKS.map(([cuisine, marks]) =>
    [cuisine, marks.filter((mark) => lines.some((ws) => hasMark(ws, mark))).length] as const);
  const best = Math.max(...counts.map(([, n]) => n));
  if (best < 2) return null;
  const top = counts.filter(([, n]) => n === best);
  return top.length === 1 ? top[0][0] : null;
}
