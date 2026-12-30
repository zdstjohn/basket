// The kids' picks in Plan my week, as pure functions: who is asked, which three dinners each kid sees, and which picks
// still fit the week. No React, no I/O, no clock, no chance: the same `seed` gives a kid the same three photos.
import { mealFlags } from '@/lib/domain/flags';
import { inRunning, noSwapPeople, type KidPick, type PlanBase, type PlanCandidate } from '@/lib/domain/plan';
import { hasChange } from '@/lib/domain/scaling';
import type { Person } from '@/lib/domain/types';
import { cuisineOf, mainProtein } from '@/lib/domain/variety';
import { latestAnswer, summarize } from '@/lib/domain/verdicts';
import { photoVerdict } from '@/lib/photos/verdict';
import { nightAnswer, type AnswersDraft } from './answers';

/** How many photos a kid chooses from. */
export const CHOICES = 3;

/** Someone just added is 0 until their age is given, so nobody under 2 is asked. */
export const kidsOf = (people: Person[]): Person[] => people.filter((p) => p.age >= 2 && p.age <= 17);

/** A dinner a kid can be shown: never one without a photo. */
export interface KidDinner { c: PlanCandidate; photo: string }

/** Dinners with a photo good enough to fill the width, that could be planned this week: no allergy for anyone. */
export function kidDinners(
  list: { c: PlanCandidate; photo: string | null; width: number | null }[], base: PlanBase, broken: ReadonlySet<string>,
): KidDinner[] {
  const input = { ...base, fresh: [], newCount: 0 as const, rejected: {}, leftOpen: [] };
  const seen = new Set<string>();
  return list.flatMap(({ c, photo, width }) => {
    if (!photo || photoVerdict('tile', width) !== 'ok' || broken.has(c.meal.id) || seen.has(c.meal.id) || !inRunning(c, input)) return [];
    seen.add(c.meal.id);
    return [{ c, photo }];
  });
}

/** The nights there are to pick for. */
export interface Room { nights: number; slow: number }

export function roomFor(a: Pick<AnswersDraft, 'nights'>, base: Pick<PlanBase, 'open' | 'busy'>): Room {
  const answers = base.open.map((d) => nightAnswer(a, d, base.busy));
  return { nights: answers.filter((x) => x !== 'off').length, slow: answers.filter((x) => x === 'cook').length };
}

/** These dinners can each have a night: a slow one never gets a quick night. */
const fits = (list: KidDinner[], room: Room): boolean =>
  list.length <= room.nights && list.filter((d) => d.c.quick === null).length <= room.slow;

/** The picks that still stand, in the order made: the dinner can still be had, the kid is still here, a night is left. */
export function standing(picks: KidPick[], kids: Person[], dinners: KidDinner[], room: Room): KidPick[] {
  const held: KidDinner[] = [];
  return picks.filter((p) => {
    const d = dinners.find((x) => x.c.meal.id === p.mealId);
    if (!d || held.includes(d) || !kids.some((k) => k.id === p.personId) || !fits([...held, d], room)) return false;
    held.push(d);
    return true;
  });
}

/** 0 to 1, the same for the same text. */
function chance(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

/** How well a dinner suits this kid. Null: never shown to them. */
function suits(d: KidDinner, kid: Person, base: PlanBase, seed: string): number | null {
  const { meal } = d.c;
  if (mealFlags(meal, base.people).some((f) => f.kind === 'dislike' && f.people.some((p) => p.id === kid.id) && !hasChange(meal, kid, f.food))) return null;
  const last = latestAnswer(base.verdicts, meal.id);
  const mine = last?.votes[kid.id];
  let score = mine === 'up' ? 30 : mine === 'down' ? -40 : 0;
  if (last) {
    const { liked, tried } = summarize(last);
    if (tried > 0) score += Math.round((liked / tried) * 10);
  }
  if (meal.isFavorite) score += 8;
  score += Math.min((base.usesUp?.(meal) ?? []).length * 8, 16);
  // A dinner someone at the table has nothing to eat with comes last.
  if (noSwapPeople(meal, base.people).length > 0) score -= 50;
  return score + chance(`${seed}|${kid.id}|${meal.id}`) * 15;
}

/**
 * The dinners `kid` chooses from, at most three: none another kid has, none that would leave a pick without a night,
 * and unlike each other where there is a choice. The ones in `held` (already on the screen) keep their places.
 */
export function offerFor(o: {
  kid: Person; dinners: KidDinner[]; picks: KidPick[]; room: Room; base: PlanBase; seed: string; held?: string[];
}): KidDinner[] {
  const theirs = new Set(o.picks.filter((p) => p.personId !== o.kid.id).map((p) => p.mealId));
  const taken = o.dinners.filter((d) => theirs.has(d.c.meal.id));
  let left = o.dinners.flatMap((d) => {
    if (theirs.has(d.c.meal.id) || !fits([...taken, d], o.room)) return [];
    const score = suits(d, o.kid, o.base, o.seed);
    return score === null ? [] : [{ d, score }];
  });
  const places: (KidDinner | null)[] = (o.held ?? []).slice(0, CHOICES).map((id) => left.find((x) => x.d.c.meal.id === id)?.d ?? null);
  while (places.length < CHOICES) places.push(null);
  left = left.filter((x) => !places.includes(x.d));
  for (let i = 0; i < CHOICES; i++) {
    if (places[i]) continue;
    const alike = (d: KidDinner): number => places.reduce((sum, p) => {
      if (!p) return sum;
      const protein = mainProtein(d.c.meal);
      const cuisine = cuisineOf(d.c.meal);
      return sum + (protein !== null && protein === mainProtein(p.c.meal) ? 12 : 0) + (cuisine !== null && cuisine === cuisineOf(p.c.meal) ? 8 : 0);
    }, 0);
    const best = left.map((x) => ({ d: x.d, score: x.score - alike(x.d) })).sort((a, b) => b.score - a.score || (a.d.c.meal.id < b.d.c.meal.id ? -1 : 1))[0];
    if (!best) break;
    places[i] = best.d;
    left = left.filter((x) => x.d !== best.d);
  }
  return places.filter((d) => d !== null);
}

/** How many more dinners it takes for the last kid to have three left to choose from. */
export function toFind(kids: number, dinners: KidDinner[], room: Room): { want: number; quick: number } {
  const pickers = Math.min(kids, room.nights);
  if (pickers === 0) return { want: 0, quick: 0 };
  const need = pickers - 1 + CHOICES;
  // With fewer nights that have time than kids, the last ones choose among the quick dinners.
  const quickNeed = room.slow >= pickers ? 0 : pickers - room.slow - 1 + CHOICES;
  const quick = Math.max(0, quickNeed - dinners.filter((d) => d.c.quick !== null).length);
  const want = Math.min(7, Math.max(need - dinners.length, quick));
  return { want, quick: Math.min(quick, want) };
}

/** A kid's pick on the week: the first one for that dinner. */
export const pickedBy = (picks: KidPick[] | undefined, mealId: string): string | null =>
  picks?.find((p) => p.mealId === mealId)?.personId ?? null;
