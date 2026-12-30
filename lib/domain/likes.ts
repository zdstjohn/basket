// What a household says it likes for Plan my week: the kinds of cooking, a few cravings, and what it is tired of. Pure.
import { cleanFood } from './families';
import { findFlags } from './flags';
import type { Taste } from './tastes';
import type { Person } from './types';
import { words } from './words';

export interface Likes {
  tastes: Taste[];
  /** Foods or dishes wanted this week, one dinner each. */
  cravings: string[];
  /** Foods or dishes left out this week. Kept to our own server: never sent to a recipe service. */
  avoid: string[];
}

export const NO_LIKES: Likes = { tastes: [], cravings: [], avoid: [] };

export const MAX_CRAVINGS = 3;
export const MAX_AVOID = 8;
/** The longest one of either can be. */
export const LIKE_CHARS = 40;

/** Something was picked, so every night cooked gets a new recipe unless the household says otherwise. */
export const picked = (l: Pick<Likes, 'tastes' | 'cravings'>): boolean => l.tastes.length > 0 || l.cravings.length > 0;

const keyOf = (s: string): string => words(s).join(' ');

export type AddProblem = 'full' | 'long' | null;

/** `list` with the typed ones added, once each; what did not fit comes back in `left`, with why. */
export function addLikes(list: string[], typed: string[], max: number): { list: string[]; left: string[]; problem: AddProblem } {
  const out = [...list];
  for (const [i, t] of typed.entries()) {
    const food = cleanFood(t.normalize('NFC'));
    if (food === null && t.trim().length > LIKE_CHARS) return { list: out, left: typed.slice(i), problem: 'long' };
    if (food === null || keyOf(food) === '' || out.some((x) => keyOf(x) === keyOf(food))) continue;
    if (out.length >= max) return { list: out, left: typed.slice(i), problem: 'full' };
    out.push(food);
  }
  return { list: out, left: [], problem: null };
}

/** Dishes and shapes people mean by one word, which a recipe's own words may not say. */
const KINDS: Readonly<Record<string, readonly string[]>> = {
  pasta: [
    'spaghetti', 'penne', 'linguine', 'fettuccine', 'rigatoni', 'macaroni', 'mac and cheese', 'lasagna', 'lasagne', 'ziti', 'orzo', 'gnocchi',
    'ravioli', 'tortellini', 'farfalle', 'fusilli', 'rotini', 'tagliatelle', 'pappardelle', 'bucatini', 'orecchiette',
    'cavatappi', 'cannelloni', 'manicotti', 'carbonara', 'bolognese', 'alfredo',
  ],
  noodle: ['ramen', 'udon', 'soba', 'lo mein', 'chow mein', 'pad thai', 'pho', 'vermicelli', 'yakisoba', 'japchae'],
  soup: ['stew', 'chowder', 'bisque', 'minestrone', 'pho', 'ramen', 'pozole', 'gumbo', 'gazpacho', 'chili'],
  curry: ['masala', 'korma', 'vindaloo', 'saag', 'rendang', 'massaman'],
  beef: ['steak', 'brisket', 'burger', 'hamburger', 'cheeseburger', 'sirloin'],
  pork: ['bacon', 'ham', 'prosciutto', 'pancetta', 'chorizo', 'carnitas', 'pepperoni'],
  taco: ['taquito'],
  burger: ['hamburger', 'cheeseburger'],
  rice: ['risotto', 'paella', 'biryani', 'pilaf', 'jambalaya', 'bibimbap'],
};

/** "Chicken broth" is no chicken dinner, unless broth is what was named. */
const FLAVOR = new Set(['broth', 'stock', 'bouillon']);

const holds = (ws: readonly string[], phrase: readonly string[]): boolean =>
  phrase.length > 0 && ws.some((_, i) => phrase.every((w, k) => ws[i + k] === w));

/** The dish is `food`, or has it: by its name, by its ingredient lines, or as one of a kind (spaghetti is pasta). */
export function isOf(food: string, title: string, lines: string[]): boolean {
  const want = words(food);
  if (want.length === 0) return false;
  const name = words(title);
  const named = [want, ...(want.length === 1 ? (KINDS[want[0]] ?? []).map(words) : [])];
  if (named.some((p) => holds(name, p))) return true;
  const own = lines.filter((l) => want.some((w) => FLAVOR.has(w)) || !words(l).some((w) => FLAVOR.has(w)));
  if (own.some((l) => named.some((p) => holds(words(l), p)))) return true;
  // The same families an allergy or a won't-eat is read with: mushrooms are cremini too. "Often has it" is not enough.
  const eater = { id: 'likes', name: '', allergies: [], dislikes: [food] } as unknown as Person;
  return findFlags(own, [eater]).some((f) => !f.often);
}

/** One of the things left out this week. */
export const isLeftOut = (avoid: string[], title: string, lines: string[]): boolean => avoid.some((a) => isOf(a, title, lines));
