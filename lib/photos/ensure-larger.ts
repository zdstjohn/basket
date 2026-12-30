import type { MealRow } from '@/lib/db/rows';
import { isSpoonacularUrl } from '@/lib/recipes/url';
import { isSmall } from './plate';

type Needs = Pick<MealRow, 'id' | 'photo_path' | 'photo_url' | 'photo_width' | 'source_url'>;

const KEY = 'basket-larger-photos';
/** Dinners asked about, by id, kept on the device so a page with nothing better is not read on every visit. */
const MOST = 300;
const asked = new Set<string>();
let queue: Promise<void> = Promise.resolve();

const readAsked = (): string[] => {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
};

const remember = (id: string): void => {
  try {
    localStorage.setItem(KEY, JSON.stringify([...readAsked().filter((x) => x !== id), id].slice(-MOST)));
  } catch {
    // Private mode or a full disk: it is asked again another day.
  }
};

/**
 * Browser only. For dinners saved with Spoonacular's small photo, asks the server once per device to look for a larger one
 * on the recipe's own page, one at a time. Never throws and is never awaited; live updates bring in what it finds.
 */
export function ensureLarger(meals: Needs[]): void {
  const before = new Set(readAsked());
  for (const m of meals) {
    if (m.photo_path || !m.photo_url || !m.source_url || !isSmall(m.photo_width)) continue;
    if (!isSpoonacularUrl(m.photo_url) || isSpoonacularUrl(m.source_url) || before.has(m.id) || asked.has(m.id)) continue;
    asked.add(m.id);
    queue = queue.then(async () => {
      try {
        const res = await fetch('/api/meals/photo', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ mealId: m.id }),
        });
        if (res.ok) remember(m.id);
      } catch {
        // Offline: asked again on a later visit.
      }
    });
  }
}

/** Tests only. */
export function resetEnsureLarger(): Promise<void> {
  asked.clear();
  return queue;
}
