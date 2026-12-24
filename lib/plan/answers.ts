// Plan my week's questions, as pure functions: what the household has, which nights it cooks and what kind of week it
// is, turned into what the scorer reads. No React, no I/O. The answers shape this draft only: they never change the
// busy nights the household saved.
import type { KidPick, Night, PlanBase } from '@/lib/domain/plan';
import type { Meal } from '@/lib/domain/types';
import type { Day } from '@/lib/domain/weeks';

export type NightAnswer = 'cook' | 'quick' | 'off';

export interface PlanAnswers {
  nights: Partial<Record<Day, NightAnswer>>;
  /** "As little as possible": dinners that use what is there come before favorites. */
  shopLess: boolean;
  /** The dinners the kids chose; absent when nobody was asked. */
  picks?: KidPick[];
}

/** The answers while they are being given: what nobody has touched is worked out by settleAnswers. */
export interface AnswersDraft { nights: PlanAnswers['nights']; shopLess: boolean | null; picks?: KidPick[] }

export const NO_ANSWERS: AnswersDraft = { nights: {}, shopLess: null };

/** Shopping light is offered first once there is food to use; without any, a normal shop is. */
export const shopLessOf = (a: Pick<AnswersDraft, 'shopLess'>, foods: string[]): boolean => a.shopLess ?? foods.length > 0;

/** What the draft is made from: an answer for every open night, the busy ones quick unless said otherwise. */
export function settleAnswers(a: AnswersDraft, o: { open: Day[]; busy: Day[]; foods: string[] }): PlanAnswers {
  return { nights: Object.fromEntries(o.open.map((d) => [d, nightAnswer(a, d, o.busy)])), shopLess: shopLessOf(a, o.foods), ...(a.picks?.length ? { picks: a.picks } : {}) };
}

/** A night nobody answered for (or that came open since) follows the household's busy nights. */
export const nightAnswer = (a: Pick<AnswersDraft, 'nights'>, day: Day, busy: Day[]): NightAnswer =>
  a.nights[day] ?? (busy.includes(day) ? 'quick' : 'cook');

/** The scorer's base with the answers on it: "Quick" and "Cook" win over the saved busy nights for the open nights. */
export function withAnswers(base: PlanBase, a: PlanAnswers): PlanBase {
  const busy = base.days.filter((d) =>
    base.open.includes(d) ? nightAnswer(a, d, base.busy) === 'quick' : base.busy.includes(d));
  return { ...base, busy, shopLess: a.shopLess, ...(a.picks?.length ? { picks: a.picks } : {}) };
}

/** The open nights answered "Off", in week order: they stay open in the draft. */
export const offNights = (open: Day[], a: Pick<AnswersDraft, 'nights'>): Day[] => open.filter((d) => a.nights[d] === 'off');

/** Which of `foods` the week ahead uses (drafted dinners, and planned ones from today on), and which it leaves. */
export function foodsUsed(
  foods: string[], nights: Night[], base: Pick<PlanBase, 'fixed' | 'usesUp' | 'pastNights'>, mealOf: (id: string) => Meal | null,
): { used: string[]; left: string[] } {
  const got = new Set<string>();
  const past = base.pastNights ?? [];
  const meals = [
    ...base.fixed.flatMap((f) => (f.meal && !past.includes(f.day) ? [f.meal] : [])),
    ...nights.flatMap((n) => (n.kind === 'draft' ? (mealOf(n.mealId) ?? []) : [])),
  ];
  for (const m of meals) for (const f of base.usesUp?.(m) ?? []) got.add(f);
  return { used: foods.filter((f) => got.has(f)), left: foods.filter((f) => !got.has(f)) };
}

/** How many foods a new-recipe search asks for: more finds fewer recipes. */
export const SEARCH_FOODS = 3;

/** What to look for new recipes with: the foods the draft does not use yet, then the rest. */
export const foodsToFind = (u: { used: string[]; left: string[] }): string[] => [...u.left, ...u.used].slice(0, SEARCH_FOODS);

/** "chicken, spinach and rice" typed at once: one food each. A lone "mac and cheese" stays whole. */
export function splitFoods(typed: string): string[] {
  const parts = typed.split(/[,;\n]+/);
  const last = parts.length > 1 ? parts.pop()! : null;
  // "and" separates only at the end of a list.
  const tail = last === null ? [] : last.replace(/^\s*(?:and|&)\s+/i, '').split(/\s+(?:and|&)\s+/i);
  return [...parts, ...tail].map((p) => p.trim()).filter(Boolean);
}
