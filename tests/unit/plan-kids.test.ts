import { describe, expect, it } from 'vitest';
import type { RecipeDraft } from '@/lib/ai/schemas';
import { quickReason } from '@/lib/domain/busy';
import { ALL_NEW, budgetPass, placeNew, planWeek, type Night, type PlanBase, type PlanCandidate, type PlanInput } from '@/lib/domain/plan';
import type { Meal, Person } from '@/lib/domain/types';
import type { Verdict } from '@/lib/domain/verdicts';
import type { Day } from '@/lib/domain/weeks';
import { familyOfFive } from '@/lib/fixtures/household';
import { almondCurry, chili, eggScramble, falafel, jambalaya, pilaf, PLAN_FACTS, ratatouille, soup } from '@/lib/fixtures/plan';
import { NO_ANSWERS, settleAnswers, withAnswers } from '@/lib/plan/answers';
import { freshFoods } from '@/lib/plan/inputs';
import { kidDinners, kidsOf, offerFor, pickedBy, roomFor, standing, toFind, type KidDinner } from '@/lib/plan/kids';
import { savedInstead, step, toStored, type FreshEntry, type Session } from '@/lib/plan/session';
import type { RecipeOption } from '@/lib/recipes/search/provider';

const WEEK: Day[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

function cand(meal: Meal, over: Partial<PlanCandidate> = {}): PlanCandidate {
  const facts = PLAN_FACTS[meal.id] ?? { minutes: null, method: null };
  return {
    meal, sourceUrl: null, regular: false, minutes: facts.minutes, foods: freshFoods(meal), isNew: false, loved: 0,
    quick: quickReason({ totalMinutes: facts.minutes, method: facts.method, makeAhead: false }),
    ...over,
  };
}
const slow = (m: Meal) => cand(m, { quick: null });
const fast = (m: Meal) => cand(m, { quick: 'minutes' });

function input(over: Partial<PlanInput> & { prices?: Record<string, number> } = {}): PlanInput {
  const { prices = {}, ...rest } = over;
  return {
    days: WEEK, open: ['mon', 'tue', 'wed'], fixed: [], busy: [], people: familyOfFive, verdicts: [], dinners: [], today: '2026-11-29',
    pool: [falafel, jambalaya, pilaf, soup, ratatouille, chili, eggScramble].map((m) => cand(m)),
    budget: { targetCents: 20000, cushionCents: 2000 }, fresh: [], newCount: 0, rejected: {}, leftOpen: [],
    cost: (extra) => ({ cents: 15000 + extra.reduce((sum, m) => sum + (prices[m.id] ?? 1000), 0), unpriced: new Set() }),
    ...rest,
  };
}
const mealsOf = (nights: Night[]) => nights.flatMap((n) => (n.kind === 'draft' ? [n.mealId] : []));
const kid = (id: string, name: string, age: number, over: Partial<Person> = {}): Person => ({ ...familyOfFive[0], id, name, age, dislikes: [], allergies: [], ...over });

describe('placing the picks', () => {
  it('puts every pick in the week, whatever scores better', () => {
    const favorites = new Set(['ratatouille', 'falafel', 'soup']);
    const verdicts: Verdict[] = [...favorites].map((mealId) => ({ mealId, eatenOn: '2026-10-01', status: 'answered', votes: Object.fromEntries(familyOfFive.map((p) => [p.id, 'up'] as const)) }));
    const picks = [{ personId: 'a', mealId: 'pilaf' }, { personId: 'b', mealId: 'chili' }];
    expect(mealsOf(planWeek(input({ verdicts, picks })))).toEqual(expect.arrayContaining(['pilaf', 'chili']));
  });

  it('gives the slow pick the night with time, and the quick one the quick night', () => {
    const picks = [{ personId: 'a', mealId: 'soup' }, { personId: 'b', mealId: 'pilaf' }];
    const nights = planWeek(input({ open: ['mon', 'tue'], busy: ['tue'], pool: [fast(soup), slow(pilaf)], picks }));
    expect(nights.map((n) => n.kind === 'draft' && n.mealId)).toEqual(['pilaf', 'soup']);
  });

  it('never places a pick with an allergy since, or one swapped away', () => {
    const people = familyOfFive.map((p, i) => (i === 0 ? { ...p, allergies: ['tree nuts'] } : p));
    expect(mealsOf(planWeek(input({ people, pool: [cand(almondCurry), cand(soup)], picks: [{ personId: 'a', mealId: 'almond-curry' }] })))).toEqual(['soup']);
    const swapped = planWeek(input({ open: ['mon'], pool: [cand(soup), cand(pilaf)], rejected: { mon: ['soup'] }, picks: [{ personId: 'a', mealId: 'soup' }] }));
    expect(mealsOf(swapped)).toEqual(['pilaf']);
  });

  it('is never traded for money or replaced by a new recipe', () => {
    const picks = [{ personId: 'a', mealId: 'soup' }];
    const over = input({ open: ['mon'], pool: [cand(soup), cand(pilaf)], prices: { soup: 20000, pilaf: 100 }, picks });
    const nights = planWeek(over);
    expect(mealsOf(nights)).toEqual(['soup']);
    expect(budgetPass(over, nights, []).swapped).toEqual([]);
    const fresh = [cand({ ...falafel, id: 'new:x' }, { isNew: true, loved: 5 })];
    expect(mealsOf(placeNew({ ...over, fresh, newCount: 1 }, nights))).toEqual(['soup']);
  });

  it('places a new recipe a kid picked with the count at None', () => {
    const fresh = [cand({ ...falafel, id: 'new:x' }, { isNew: true, loved: 5 })];
    expect(mealsOf(planWeek(input({ fresh, picks: [{ personId: 'a', mealId: 'new:x' }] })))).toContain('new:x');
  });
});

describe('the session', () => {
  const url = 'https://example.com/tacos';
  const entry: FreshEntry = {
    option: { source: 'sites', url, site: 'example.com', title: 'Tacos', image: 'https://example.com/t.jpg', rating: 4.8, ratingCount: 300, likes: null, totalMinutes: 30, servings: 4, ingredients: ['1 lb beans'], structured: null, steps: ['Cook.'] } as RecipeOption,
    draft: { name: 'Tacos', baseServings: 4, ingredients: [{ canonical: 'black beans', amount: 1, unit: 'lb', role: 'produce' }], vegSwap: null, sourceUrl: url, photo: null, personChanges: [], steps: ['Cook.'], totalMinutes: 30, method: null, makeAhead: false, rating: 4.8, ratingCount: 300, likes: null } as RecipeDraft,
  };
  const id = 'new:https://example.com/tacos';
  const base: PlanBase = input({ picks: [{ personId: 'a', mealId: id }] });
  const load = (over = {}) => step(null, { type: 'loaded', base, stored: null, newCount: 0, now: 0, fresh: [entry], ...over }) as Session;

  it('starts with the recipes found for the kids, and keeps a pick through every later read', () => {
    const s = load();
    expect(mealsOf(s.nights)).toContain(id);
    const later = step(step(s, { type: 'pricesLanded', base }), { type: 'reloaded', base }) as Session;
    expect(mealsOf(later.nights)).toContain(id);
  });

  it('Swap takes a pick off for good', () => {
    const s = load();
    const day = s.nights.find((n) => n.kind === 'draft' && n.mealId === id)!.day;
    const next = step(step(s, { type: 'tryAnother', base, day }), { type: 'reloaded', base }) as Session;
    expect(mealsOf(next.nights)).not.toContain(id);
  });

  it('keeps the pick when a restored draft asks for fewer new recipes', () => {
    const stored = { ...toStored(load({ newCount: 2 }), '2026-11-29', '2026-11-29') };
    expect(mealsOf(load({ stored, newCount: 0 }).nights)).toContain(id);
  });

  it('never shows "Finding something new" over a pick', () => {
    const picked = { ...base, picks: [{ personId: 'a', mealId: 'soup' }] };
    const s = step(null, { type: 'loaded', base: picked, stored: null, newCount: 3, now: 0 }) as Session;
    const day = s.nights.find((n) => n.kind === 'draft' && n.mealId === 'soup')!.day;
    const asked = step(s, { type: 'newAsked', base: picked, epoch: 0, now: 0 }) as Session;
    expect(asked.newState).toBe('finding');
    expect(asked.findingDays).not.toContain(day);
  });
});

describe('with a new recipe for every night', () => {
  const recipe = (n: number) => cand({ ...falafel, id: `new:${n}` }, { isNew: true, loved: 5 });
  const picks = [{ personId: 'a', mealId: 'soup' }];

  it('a dinner of the family’s own that a kid picked keeps its night', () => {
    const got = mealsOf(planWeek(input({ picks, newCount: ALL_NEW, fresh: [recipe(1), recipe(2), recipe(3)] })));
    expect(got).toHaveLength(3);
    expect(got).toContain('soup');
    expect(got.filter((id) => id.startsWith('new:'))).toHaveLength(2);
  });

  it('nothing is looked for in its place, and it is not one the search fell short of', () => {
    const base: PlanBase = input({ picks });
    const s = step(null, { type: 'loaded', base, stored: null, newCount: ALL_NEW, now: 0 }) as Session;
    const day = s.nights.find((n) => n.kind === 'draft' && n.mealId === 'soup')!.day;
    const asked = step(s, { type: 'newAsked', base, epoch: 0, now: 0 }) as Session;
    expect(asked.findingDays).toHaveLength(2);
    expect(asked.findingDays).not.toContain(day);
    const short = step(asked, { type: 'newFailed', epoch: 0 }) as Session;
    expect(savedInstead(short, picks)).toHaveLength(2);
    expect(savedInstead(short, picks)).not.toContain(day);
  });
});

describe('answers', () => {
  it('carry the picks to the scorer, and nothing when there are none', () => {
    const picks = [{ personId: 'a', mealId: 'soup' }];
    const o = { open: WEEK, busy: [], foods: [] };
    expect(withAnswers(input(), settleAnswers({ ...NO_ANSWERS, picks }, o)).picks).toEqual(picks);
    expect(settleAnswers({ ...NO_ANSWERS, picks: [] }, o)).not.toHaveProperty('picks');
  });
});

describe('who and what', () => {
  it('asks people from 2 to 17', () => {
    expect(kidsOf([kid('a', 'A', 0), kid('b', 'B', 2), kid('c', 'C', 17), kid('d', 'D', 18)]).map((p) => p.id)).toEqual(['b', 'c']);
  });

  it('shows only dinners with a good photo that anyone in the house can be served', () => {
    const people = familyOfFive.map((p, i) => (i === 0 ? { ...p, allergies: ['tree nuts'] } : p));
    const list = [
      { c: cand(soup), photo: 's.jpg', width: 800 }, { c: cand(pilaf), photo: null, width: null },
      { c: cand(chili), photo: 'c.jpg', width: 200 }, { c: cand(almondCurry), photo: 'a.jpg', width: 800 },
      { c: cand(falafel), photo: 'f.jpg', width: null }, { c: cand(ratatouille), photo: 'r.jpg', width: 800 },
    ];
    expect(kidDinners(list, input({ people }), new Set(['ratatouille'])).map((d) => d.c.meal.id)).toEqual(['soup', 'falafel']);
  });

  it('counts the nights as answered', () => {
    expect(roomFor({ nights: { mon: 'off', tue: 'cook' } }, { open: ['mon', 'tue', 'wed', 'thu'], busy: ['tue', 'wed'] })).toEqual({ nights: 3, slow: 2 });
  });
});

describe('the three photos', () => {
  const base = input();
  const d = (c: PlanCandidate): KidDinner => ({ c, photo: 'x.jpg' });
  const dinners = [slow(falafel), slow(jambalaya), slow(pilaf), fast(soup), fast(ratatouille), fast(chili), fast(eggScramble)].map(d);
  const room = { nights: 5, slow: 5 };
  const maya = kid('maya', 'Maya', 8);
  const theo = kid('theo', 'Theo', 6);
  const ids = (list: KidDinner[]) => list.map((x) => x.c.meal.id);
  const offer = (over = {}) => ids(offerFor({ kid: maya, dinners, picks: [], room, base, seed: '2026-11-29', ...over }));

  it('are three, the same each time she looks', () => {
    expect(new Set(offer()).size).toBe(3);
    expect(offer()).toEqual(offer());
  });

  it('leave out what another kid has, but not her own pick', () => {
    const [first] = offer();
    expect(offer({ picks: [{ personId: 'theo', mealId: first }] })).not.toContain(first);
    expect(offer({ picks: [{ personId: 'maya', mealId: first }] })).toContain(first);
  });

  it('are all quick once the nights with time are taken', () => {
    const got = offer({ room: { nights: 3, slow: 1 }, picks: [{ personId: 'theo', mealId: 'falafel' }] });
    expect(got).toHaveLength(3);
    expect(got.every((id) => ['soup', 'ratatouille', 'chili', 'egg-scramble'].includes(id))).toBe(true);
    expect(offer({ room: { nights: 1, slow: 1 }, picks: [{ personId: 'theo', mealId: 'falafel' }] })).toEqual([]);
  });

  it('never hold a food she won’t eat', () => {
    const picky = kid('maya', 'Maya', 8, { dislikes: ['eggs'] });
    const got = ids(offerFor({ kid: picky, dinners: [slow(soup), slow(eggScramble)].map(d), picks: [], room, base: { ...base, people: [picky] }, seed: 's' }));
    expect(got).toEqual(['soup']);
  });

  it('keep their places when one has to go', () => {
    const held = offer();
    const next = offer({ held, dinners: dinners.filter((x) => x.c.meal.id !== held[1]) });
    expect([next[0], next[2]]).toEqual([held[0], held[2]]);
    expect(next[1]).not.toBe(held[1]);
  });

  it('keep only the picks that still have a night', () => {
    const picks = [{ personId: 'maya', mealId: 'falafel' }, { personId: 'theo', mealId: 'soup' }, { personId: 'gone', mealId: 'chili' }];
    expect(standing(picks, [maya, theo], dinners, room)).toEqual(picks.slice(0, 2));
    expect(standing(picks, [maya, theo], dinners, { nights: 2, slow: 0 })).toEqual([picks[1]]);
    expect(standing(picks, [maya, theo], dinners.filter((x) => x.c.meal.id !== 'soup'), room)).toEqual([picks[0]]);
  });

  it('ask for enough that the last kid still has three', () => {
    expect(toFind(3, dinners, room)).toEqual({ want: 0, quick: 0 });
    expect(toFind(3, dinners.slice(0, 2), room)).toEqual({ want: 3, quick: 0 });
    expect(toFind(3, dinners.slice(0, 3), { nights: 3, slow: 0 })).toEqual({ want: 5, quick: 5 });
    expect(toFind(3, [], { nights: 0, slow: 0 })).toEqual({ want: 0, quick: 0 });
  });

  it('say whose pick a dinner is', () => {
    expect(pickedBy([{ personId: 'maya', mealId: 'soup' }], 'soup')).toBe('maya');
    expect(pickedBy(undefined, 'soup')).toBeNull();
  });
});
