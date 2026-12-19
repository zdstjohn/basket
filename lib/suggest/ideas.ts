/**
 * Talk to Basket (spec docs/superpowers/specs/2026-12-15-talk-to-basket-design.md): the session's asks and the guard
 * on the model's ideas. No server-only import: the talk sheet uses nextAsks.
 */

/** One dinner idea: a favorite the household has (by id), or a new dish title to search for. */
export type Idea = { kind: 'favorite'; mealId: string; why: string } | { kind: 'new'; title: string; why: string };

/** Asks kept per session; the next one starts a fresh session. */
export const MAX_ASKS = 5;
/** Longest ask, in characters. */
export const MAX_ASK_CHARS = 500;
/** Most cards shown. */
export const MAX_IDEAS = 5;

/** The session's asks after a new one: trimmed and cut at 500; a blank ask changes nothing; a 6th starts fresh. */
export function nextAsks(prev: string[], ask: string): string[] {
  const a = ask.trim().slice(0, MAX_ASK_CHARS);
  if (!a) return prev;
  return prev.length >= MAX_ASKS ? [a] : [...prev, a];
}

/**
 * The ideas worth showing: favorites only when the id is the household's, no repeated favorite or new title
 * (trimmed, any case), no blank title, in the model's order, at most 5.
 */
/**
 * A "why" that vouches for safety (allergies, "safe", "-free" diets) is cleared: only the app's own allergy lines,
 * from the meal's real ingredients, may say that (review I5, Dec 19). Over-clearing an ordinary line costs little.
 */
const SAFETY_CLAIM = /allerg|\bsafe\b|\bsafely\b|[a-z]+[- ]free\b|\bceliac|anaphyla|\bepipen/i;
function safeWhy(why: string): string {
  return SAFETY_CLAIM.test(why) ? '' : why;
}

export function cleanIdeas(ideas: Idea[], favoriteIds: ReadonlySet<string>): Idea[] {
  const out: Idea[] = [];
  const seen = new Set<string>();
  for (const idea of ideas) {
    let key: string;
    if (idea.kind === 'favorite') {
      if (!favoriteIds.has(idea.mealId)) continue;
      key = `f:${idea.mealId}`;
    } else {
      const title = idea.title.trim();
      if (!title) continue;
      key = `n:${title.toLowerCase()}`;
    }
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...idea, why: safeWhy(idea.why) });
    if (out.length >= MAX_IDEAS) break;
  }
  return out;
}
