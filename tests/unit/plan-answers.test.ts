import { describe, expect, it } from 'vitest';
import type { Night, PlanBase } from '@/lib/domain/plan';
import type { Meal } from '@/lib/domain/types';
import type { Day } from '@/lib/domain/weeks';
import { jambalaya, pilaf, ratatouille } from '@/lib/fixtures/plan';
import { foodsToFind, foodsUsed, NO_ANSWERS, offNights, settleAnswers, splitFoods, withAnswers } from '@/lib/plan/answers';

const DAYS: Day[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const base = (over: Partial<PlanBase> = {}): PlanBase => ({
  days: DAYS, open: ['mon', 'tue', 'wed'], fixed: [], busy: ['sun', 'tue'], pool: [], people: [], verdicts: [], dinners: [],
  today: '2026-11-29', budget: { targetCents: 20000, cushionCents: 0 }, cost: () => ({ cents: 0, unpriced: new Set() }), ...over,
});

describe('the answers', () => {
  it('untouched: every open night is cooked, the busy ones quick, and shopping is light only with food to use', () => {
    expect(settleAnswers(NO_ANSWERS, { open: ['mon', 'tue'], busy: ['tue', 'fri'], foods: ['feta'] }))
      .toEqual({ nights: { mon: 'cook', tue: 'quick' }, shopLess: true });
    expect(settleAnswers(NO_ANSWERS, { open: [], busy: [], foods: [] })).toEqual({ nights: {}, shopLess: false });
  });

  it('what was picked stands, and an answer for a night since planned is dropped', () => {
    expect(settleAnswers({ nights: { tue: 'cook', fri: 'off' }, shopLess: false }, { open: ['tue'], busy: ['tue'], foods: ['feta'] }))
      .toEqual({ nights: { tue: 'cook' }, shopLess: false });
  });

  it('win over the saved busy nights on open nights only; a night nobody answered for follows them', () => {
    const b = withAnswers(base(), { nights: { mon: 'quick', tue: 'cook' }, shopLess: true });
    expect(b.busy).toEqual(['sun', 'mon']);
    expect(b.shopLess).toBe(true);
    expect(withAnswers(base(), { nights: {}, shopLess: false }).busy).toEqual(['sun', 'tue']);
  });

  it('leave only the open nights answered Off', () => {
    expect(offNights(['mon', 'wed'], { nights: { wed: 'off', fri: 'off', mon: 'cook' } })).toEqual(['wed']);
  });
});

describe('foodsUsed', () => {
  const uses = (m: Meal) => ({ [ratatouille.id]: ['zucchini'], [pilaf.id]: ['quinoa'], [jambalaya.id]: ['beans'] })[m.id] ?? [];
  const night = (day: Day, mealId: string): Night => ({ day, kind: 'draft', mealId, isNew: false, points: [], addsCents: null });
  const mealOf = (id: string) => [ratatouille, pilaf, jambalaya].find((m) => m.id === id) ?? null;
  const foods = ['beans', 'zucchini', 'quinoa', 'feta'];

  it('counts drafted dinners and planned ones still ahead, not one already eaten', () => {
    const fixed = [
      { day: 'sun' as Day, meal: jambalaya, sourceUrl: null, foods: [] }, { day: 'fri' as Day, meal: pilaf, sourceUrl: null, foods: [] },
    ];
    const got = foodsUsed(foods, [night('mon', ratatouille.id), { day: 'tue', kind: 'open', why: 'chosen' }], base({ fixed, usesUp: uses, pastNights: ['sun'] }), mealOf);
    expect(got).toEqual({ used: ['zucchini', 'quinoa'], left: ['beans', 'feta'] });
    expect(foodsToFind(got)).toEqual(['beans', 'feta', 'zucchini']);
  });
});

describe('splitFoods', () => {
  it.each([
    ['chicken, spinach, rice', ['chicken', 'spinach', 'rice']], ['chicken, spinach and rice', ['chicken', 'spinach', 'rice']],
    ['eggs, milk, and feta', ['eggs', 'milk', 'feta']], ['mac and cheese', ['mac and cheese']], ['bell peppers', ['bell peppers']],
    [' , ,', []], ['', []],
  ])('%j → %j', (typed, foods) => expect(splitFoods(typed)).toEqual(foods));
});
