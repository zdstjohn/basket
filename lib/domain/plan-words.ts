import { dayName, formatMinutes } from '@/lib/week/format';
import { formatDollars } from './money-input';
import type { QuickReason } from './busy';
import { namesLabel, personLabel } from './flags';
import type { OpenWhy, Point } from './plan';
import { TASTE_LABEL, type Taste } from './tastes';
import type { Person } from './types';
import { CUISINE_LABEL, PROTEIN_LABEL } from './variety';
import { verdictWords, type Verdict } from './verdicts';
import { singular } from './words';
import type { Day } from './weeks';

// Every sentence Plan my week shows. Points and scores are never shown: they stay in the planner.

export interface WordsCtx {
  day: Day;
  people: Person[];
  verdict: Verdict | null;
  lastHad: string | null;
  minutes: number | null;
  /** `popularity(facts)` of a new recipe. */
  loved: string | null;
  /** What they said they were craving, when this dinner is it. */
  craving?: string | null;
  drafted: number;
  priciest: boolean;
  /** Whose pick this dinner is. */
  pickedBy?: string | null;
}

const joinAnd = (list: string[]): string =>
  list.length <= 1 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
const days = (list: Day[]): string => joinAnd(list.map(dayName));
const plural = (n: number, one: string, many: string): string => (n === 1 ? one : many);
const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

const monthDay = (ymd: string): string =>
  new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${ymd}T00:00:00Z`));

const find = (points: Point[], key: Point['key']): Point | undefined => points.find((p) => p.key === key);
const has = (points: Point[], key: Point['key']): boolean => points.some((p) => p.key === key);

const peopleOf = (p: Point, ctx: WordsCtx): Person[] =>
  (p.people ?? []).flatMap((id) => ctx.people.find((x) => x.id === id) ?? []);

/** The verdict words without their " · N didn’t try" tail. */
function verdictShort(ctx: WordsCtx): string | null {
  const w = ctx.verdict ? verdictWords(ctx.verdict) : null;
  return w ? w.replace(/ · \d+ didn’t try$/, '') : null;
}

function quickWords(p: Point, ctx: WordsCtx): string {
  const r: QuickReason = p.quick ?? 'minutes';
  if (r === 'slow_cooker') return 'Slow cooker';
  if (r === 'make_ahead') return 'Made ahead';
  if (r === 'no_cook') return 'No cooking';
  return ctx.minutes !== null ? formatMinutes(ctx.minutes) : 'Quick';
}

const sharedFoods = (p: Point): string => joinAnd(p.foods ?? []);
/** The first two use-it-up foods a dinner uses. */
const leftFoods = (p: Point): string => joinAnd((p.foods ?? []).slice(0, 2));

/**
 * "Chicken thighs are on sale", "Milk is on sale", "Chicken thighs and bell peppers are on sale": the first two foods,
 * "are" for two or for one whose last word is plural.
 */
export function saleWords(foods: string[]): string {
  const two = foods.slice(0, 2);
  const last = (two[0] ?? '').trim().split(/\s+/).pop()?.toLowerCase() ?? '';
  const are = two.length > 1 || singular(last) !== last;
  return `${capital(joinAnd(two))} ${are ? 'are' : 'is'} on sale`;
}

export function reasonLine(points: Point[], ctx: WordsCtx): string {
  const parts: string[] = [];
  const isNew = has(points, 'new');

  const noSwap = find(points, 'no_swap');
  if (noSwap) {
    const who = peopleOf(noSwap, ctx);
    if (who.length > 0) parts.push(`${namesLabel(who, ctx.people)} ${who.length === 1 ? 'has' : 'have'} no swap saved`);
  }
  if (ctx.craving) parts.push(`You’re craving ${ctx.craving}`);
  // What is there comes first, and then neither a food another night shares nor "A favorite" adds to it.
  const useUp = find(points, 'use_up');
  const usesYours = !!useUp && (useUp.foods?.length ?? 0) > 0;
  if (usesYours) parts.push(`Uses your ${leftFoods(useUp)}`);
  if (isNew && ctx.loved) parts.push(ctx.loved);
  // The row already says "quick" and how many minutes: only another reason it is quick is said here.
  const quick = find(points, 'quick');
  if (quick && quick.quick && quick.quick !== 'minutes') parts.push(quickWords(quick, ctx));
  if (has(points, 'regular')) parts.push('A regular');
  const sale = find(points, 'sale');
  if (sale && (sale.foods?.length ?? 0) > 0) parts.push(saleWords(sale.foods ?? []));
  if (has(points, 'all_liked') || has(points, 'most_liked')) {
    const v = verdictShort(ctx);
    if (v) parts.push(v);
  }
  const shares = find(points, 'shares');
  if (!usesYours && shares && (shares.foods?.length ?? 0) > 0) {
    parts.push(`Uses ${shares.day ? `${dayName(shares.day)}’s ` : ''}${sharedFoods(shares)}`);
  }
  // No dinner date on record never means "not made yet": the family may have cooked it for years before the app (M7).
  const rested = find(points, 'rested');
  if (rested) {
    const had = rested.lastHad === undefined ? ctx.lastHad : rested.lastHad;
    if (had) parts.push(`Not had since ${monthDay(had)}`);
  }
  if (!usesYours && has(points, 'favorite')) parts.push('A favorite');

  return parts.length > 0 ? parts.slice(0, 2).join(' · ') : isNew ? 'New to you' : 'A favorite';
}

const MOST_OF: Record<number, string> = { 2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six', 7: 'seven' };

export function whyLists(points: Point[], ctx: WordsCtx): { forIt: string[]; against: string[] } {
  const forIt: string[] = [];
  const against: string[] = [];
  const isNew = has(points, 'new');

  if (ctx.pickedBy) forIt.push(`${ctx.pickedBy} picked it`);
  if (ctx.craving) forIt.push(`You’re craving ${ctx.craving}`);
  const useUp = find(points, 'use_up');
  if (useUp && (useUp.foods?.length ?? 0) > 0) forIt.push(`Uses the ${joinAnd(useUp.foods ?? [])} you have`);
  const sale = find(points, 'sale');
  if (sale && (sale.foods?.length ?? 0) > 0) forIt.push(`${saleWords(sale.foods ?? [])} this week`);
  if (has(points, 'regular')) forIt.push('A regular in your house');
  if (has(points, 'all_liked') || has(points, 'most_liked')) {
    const w = ctx.verdict ? verdictWords(ctx.verdict) : null;
    if (w) forIt.push(ctx.lastHad ? `${w} · last had ${monthDay(ctx.lastHad)}` : w);
  }
  if (has(points, 'favorite')) forIt.push('A favorite nobody has answered about yet');
  const shares = find(points, 'shares');
  if (shares && (shares.foods?.length ?? 0) > 0) {
    forIt.push(`Uses the ${sharedFoods(shares)} you’re buying for ${shares.day ? dayName(shares.day) : 'another night'}`);
  }
  const quick = find(points, 'quick');
  if (quick) forIt.push(`Quick enough for the night: ${quickWords(quick, ctx).toLowerCase()}`);
  if (isNew) forIt.push(ctx.loved ? `New to you · ${ctx.loved}` : 'New to you');
  const rested = find(points, 'rested');
  if (rested) {
    const had = rested.lastHad === undefined ? ctx.lastHad : rested.lastHad;
    if (had) forIt.push(`Not had since ${monthDay(had)}`);
  }

  const cost = find(points, 'cost');
  if (cost && cost.points < 0 && cost.cents !== undefined) {
    const most = ctx.priciest && ctx.drafted >= 2 && MOST_OF[ctx.drafted] ? `, the most of the ${MOST_OF[ctx.drafted]}` : '';
    against.push(`${addsLine(cost.cents)}${most}`);
  }
  if (has(points, 'over_cushion')) against.push('Takes the week past your wiggle room');
  else if (has(points, 'over_budget')) against.push('Takes the week past your budget');
  for (const p of points.filter((x) => x.key === 'wont_eat')) {
    for (const who of peopleOf(p, ctx)) {
      against.push(`${personLabel(who, ctx.people)} won’t eat the ${p.foods?.[0] ?? 'food'}, and no swap is saved`);
    }
  }
  const noSwap = find(points, 'no_swap');
  if (noSwap) {
    const who = peopleOf(noSwap, ctx);
    if (who.length > 0) against.push(`${namesLabel(who, ctx.people)} ${who.length === 1 ? 'has' : 'have'} no swap saved for this one`);
  }
  for (const p of points) {
    const when = p.side === 'after' ? 'after' : 'before';
    if (p.key === 'same_protein' && p.protein) against.push(`${capital(PROTEIN_LABEL[p.protein])} again, like the night ${when}`);
    const cuisine = p.taste ? TASTE_LABEL[p.taste] : p.cuisine ? CUISINE_LABEL[p.cuisine] : null;
    if (p.key === 'same_cuisine' && cuisine) against.push(`${cuisine} again, like the night ${when}`);
  }
  return { forIt, against };
}

export function openWhy(why: OpenWhy): string {
  if (why === 'none_quick') return 'Nothing quick enough in your favorites.';
  if (why === 'none_left') return 'Nothing else fits without repeating.';
  return 'You left this night open.';
}

export const exhaustedLine = (day: Day): string => `That’s everything that fits ${dayName(day)}.`;

export function addsLine(cents: number | null): string {
  return cents === null ? 'Not priced yet' : `Adds about ${formatDollars(Math.round(cents / 100) * 100)}`;
}

export const entryLine = (open: number): string =>
  `Fills the ${open} open ${plural(open, 'night', 'nights')}. Nothing is saved until you say so.`;

export function meterNote(o: { drafted: number; exact: boolean; pricing: boolean; unpriced: number; storeName: string }): string[] {
  const out: string[] = [];
  if (o.drafted > 0) {
    const what = o.drafted === 1 ? 'this 1 dinner' : `these ${o.drafted} dinners`;
    out.push(`With ${what}.${o.exact ? ` ${o.storeName} prices today, whole packages.` : ''}`);
  }
  if (o.pricing) out.push(`Getting ${o.storeName} prices…`);
  else if (o.unpriced > 0) {
    out.push(`${o.unpriced} ${o.unpriced === 1 ? 'food isn’t' : 'foods aren’t'} priced yet, so this is a little low.`);
  }
  return out;
}

/** Under the title: "7 new recipes, 4 cuisines." One per new recipe, null for one with no picked cuisine. Null with none. */
export function newLine(tastes: (Taste | null)[]): string | null {
  if (tastes.length === 0) return null;
  const kinds = new Set(tastes.filter((t) => t !== null));
  const recipes = `${tastes.length} new ${plural(tastes.length, 'recipe', 'recipes')}`;
  if (kinds.size === 0) return `${recipes}.`;
  return kinds.size === 1 ? `${recipes}, ${TASTE_LABEL[[...kinds][0]]}.` : `${recipes}, ${kinds.size} cuisines.`;
}

/** A search for every night came up short: how many new ones there are, and how many are their own. */
export const shortLine = (fresh: number, own: number): string =>
  `We found ${fresh} new ${plural(fresh, 'recipe', 'recipes')} this time. The other ${own === 1 ? 'dinner is one' : `${own} dinners are ones`} you already like.`;

/** Under the title: what the week makes of the food at home. Null with none. */
export function foodsLine(u: { used: string[]; left: string[] }): string | null {
  const all = u.used.length + u.left.length;
  if (all === 0) return null;
  if (u.left.length === 0) return all === 1 ? `Uses the ${u.used[0]} you have.` : all === 2 ? `Uses both foods you have.` : `Uses all ${all} foods you have.`;
  const left = u.left.length <= 3 ? joinAnd(u.left) : `${u.left.slice(0, 2).join(', ')} and ${u.left.length - 2} more`;
  return u.used.length === 0 ? `Nothing here uses your ${left}.` : `Uses ${u.used.length} of the ${all} foods you have. Not used: ${left}.`;
}

/** The line under "Use this week". Not named use…: the hooks lint rule would take it for a hook. */
export function toAddLine(drafted: number): string {
  if (drafted <= 0) return 'Nothing to add yet.';
  return drafted === 1 ? 'Adds 1 dinner. You can change it after.' : `Adds ${drafted} dinners. You can change any of them after.`;
}

/** New recipes that didn't save at "Use this week": they stay in the draft for another try. */
export function notSavedLine(failed: Day[]): string {
  return failed.length === 0 ? PLAN_COPY.saveFailed : `${days(failed)} didn’t save. Try again.`;
}

export function budgetSwapLine(list: Day[]): string | null {
  if (list.length === 0) return null;
  return `Swapped ${days(list)} for ${list.length === 1 ? 'a cheaper dinner' : 'cheaper dinners'} to stay on budget.`;
}

export function addedLine(r: { added: Day[]; skipped: Day[]; dropped: Day[]; alreadyPlanned: Day[] }): { strong: string; rest: string | null } {
  const strong = r.added.length === 0 ? 'Nothing was added.' : `Added ${r.added.length} ${plural(r.added.length, 'dinner', 'dinners')}.`;
  const rest: string[] = [];
  if (r.skipped.length > 0) {
    rest.push(`${days(r.skipped)} already had one, so we left ${r.skipped.length === 1 ? 'it' : 'them'}.`);
  }
  if (r.alreadyPlanned.length > 0) {
    const one = r.alreadyPlanned.length === 1;
    rest.push(`${days(r.alreadyPlanned)} already had ${one ? 'this dinner' : 'these dinners'}, so we left ${one ? 'it' : 'them'}.`);
  }
  if (r.dropped.length > 0) {
    rest.push(`${days(r.dropped)} ${r.dropped.length === 1 ? 'was' : 'were'} left open.`);
  }
  if (rest.length === 0 && r.added.length === 0) rest.push('Every night already had a dinner.');
  return { strong, rest: rest.length > 0 ? rest.join(' ') : null };
}

export function undoneLine(kept: Day[]): string | null {
  if (kept.length === 0) return null;
  return `${days(kept)} changed since, so we left ${kept.length === 1 ? 'it' : 'them'}.`;
}

export function undoFailedLine(r: { removed: Day[]; failed: Day[] }): string {
  if (r.removed.length === 0 && r.failed.length === 0) return PLAN_COPY.undoFailed;
  const out: string[] = [];
  out.push(r.removed.length > 0 ? `Took out ${days(r.removed)}.` : 'Nothing was taken out.');
  if (r.failed.length > 0) out.push(`${days(r.failed)} may still be planned. Try Undo again.`);
  return out.join(' ');
}

export const PLAN_COPY = {
  draftTitle: 'Your week',
  notSavedYet: 'Nothing is saved until you say so.',
  restored: 'Picked earlier today.',
  changeAnswers: 'Change answers',
  noNew: 'No new recipe this time. These are all from your own list.',
  finding: 'Finding something new…',
  noneFound: 'We couldn’t find dinners for your week just now.',
  someFound: 'We didn’t find a dinner for every night.',
  lookAgain: 'Look again',
  offlineUse: 'You’re offline. Your draft will keep until you’re back.',
  offlineOpen: 'You’re offline. Plan my week needs a connection.',
  loadFailed: 'Couldn’t load this week.',
  saveFailed: 'That didn’t save. Try again.',
  nothingToAdd: 'Nothing to add yet.',
  undoFailed: 'We couldn’t undo that. Try again.',
  draftTag: 'Draft',
  alreadyPlanned: 'Already planned',
  nothingToBuy: 'nothing to buy',
  leftOpen: 'Left open',
  swapTail: ' It goes on the list too.',
  nothingPlanned: 'Nothing planned',
} as const;
