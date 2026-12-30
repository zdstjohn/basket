// The same dish under another link: "Easy White Chicken Chili" on one site and "White Chicken Chili" on another.
import { words } from '@/lib/domain/words';

/** Words that say nothing about which dish it is. */
const FILLER = new Set([
  'a', 'an', 'and', 'the', 'with', 'for', 'of', 'in', 'my', 'our', 'your', 'recipe', 'easy', 'best', 'simple', 'quick',
  'classic', 'perfect', 'ultimate', 'homemade',
]);

const dishWords = (name: string): Set<string> => new Set(words(name).filter((w) => w.length > 1 && !FILLER.has(w)));

/** A recipe link's own words for its dish: its last part ("/easy-white-chicken-chili-recipe/"). */
function nameInLink(url: string): string {
  try {
    return decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).at(-1) ?? '');
  } catch {
    return '';
  }
}

/** Every word of the shorter name is in the longer one; a one-word name ("Pizza") must be all there is. */
function same(a: Set<string>, b: Set<string>): boolean {
  const [short, long] = a.size <= b.size ? [a, b] : [b, a];
  if (short.size === 0 || (short.size === 1 && long.size > 1)) return false;
  return [...short].every((w) => long.has(w));
}

/** True when `title` is one of the dishes already named, or one a link in `urls` names. */
export function knownDish(title: string, titles: string[], urls: Iterable<string>): boolean {
  const dish = dishWords(title);
  return [...titles, ...[...urls].map(nameInLink)].some((n) => same(dish, dishWords(n)));
}
