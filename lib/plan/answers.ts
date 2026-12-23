// Plan my week's questions, as pure functions: what the household has, which nights it cooks and what kind of week it
// is, turned into what the scorer reads. No React, no I/O. The answers shape this draft only: they never change the
// busy nights the household saved.
import type { Night, PlanBase } from '@/lib/domain/plan';
import type { Meal } from '@/lib/domain/types';
import type { Day } from '@/lib/domain/weeks';

export type NightAnswer = 'cook' | 'quick' | 'off';

export interface PlanAnswers {
  nights: Partial<Record<Day, NightAnswer>>;
  /** "As little as possible": dinners that use what is there come before favorites. */
  shopLess: boolean;
}

/** Before anyone answers: every open night is cooked, the busy ones quick; shopping light once there is food to use. */
export function defaultAnswers(o: { open: Day[]; busy: Day[]; hasFoods: boolean }): PlanAnswers {
  return {
    nights: Object.fromEntries(o.open.map((d) => [d, o.busy.includes(d) ? 'quick' : 'cook'])),
    shopLess: o.hasFoods,
  };
}

/** A night nobody answered for (it came open since) follows the household's busy nights. */
export const nightAnswer = (a: PlanAnswers, day: Day, busy: Day[]): NightAnswer =>
  a.nights[day] ?? (busy.includes(day) ? 'quick' : 'cook');

/** The scorer's base with the answers on it: "Quick" and "Cook" win over the saved busy nights for the open nights. */
export function withAnswers(base: PlanBase, a: PlanAnswers): PlanBase {
  const busy = base.days.filter((d) =>
    base.open.includes(d) ? nightAnswer(a, d, base.busy) === 'quick' : base.busy.includes(d));
  return { ...base, busy, shopLess: a.shopLess };
}

/** The open nights answered "Off", in week order: they stay open in the draft. */
export const offNights = (open: Day[], a: PlanAnswers): Day[] => open.filter((d) => a.nights[d] === 'off');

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
