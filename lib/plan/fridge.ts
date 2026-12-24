// What a photo of the fridge turned into, as pure functions: the model's answer made safe to show. Nothing here is
// saved: a food counts as "I have it" on the shopping list, so the person checks these first. No React, no I/O.
import { cleanUseUp, foodKey, MAX_USE_UP } from '@/lib/use-up/match';

/** A food seen, with what else it could be, for changing it in one tap. */
export interface SeenFood { food: string; couldBe: string[] }

/** `foods` are filled in for the person to check; `unsure` are asked about and count for nothing until answered. */
export interface FridgeFoods { foods: SeenFood[]; unsure: SeenFood[] }

export const MAX_UNSURE = 3;
export const MAX_COULD_BE = 3;

/** The model's foods, cleaned as typed ones are, each once, the sure ones first; at most 12 and 3 to ask about. */
export function readFridge(seen: { name: string; sure: boolean; couldBe: string[] }[]): FridgeFoods {
  const taken = new Set<string>();
  const clean = (name: string): string | null => {
    const food = cleanUseUp(name);
    return food !== null && foodKey(food) !== '' ? food : null;
  };
  const pick = (sure: boolean, max: number): SeenFood[] => {
    const out: SeenFood[] = [];
    for (const s of seen) {
      if (s.sure !== sure || out.length >= max) continue;
      const food = clean(s.name);
      if (food === null || taken.has(foodKey(food))) continue;
      taken.add(foodKey(food));
      const others = new Map<string, string>();
      for (const c of s.couldBe) {
        const other = clean(c);
        if (other !== null && foodKey(other) !== foodKey(food) && !others.has(foodKey(other))) others.set(foodKey(other), other);
      }
      out.push({ food, couldBe: [...others.values()].slice(0, MAX_COULD_BE) });
    }
    return out;
  };
  const foods = pick(true, MAX_USE_UP);
  return { foods, unsure: pick(false, MAX_UNSURE) };
}
