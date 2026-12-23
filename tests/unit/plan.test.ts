import { describe, expect, it } from 'vitest';
import { quickReason } from '@/lib/domain/busy';
import {
  budgetPass,
  inRunning,
  noSwapPeople,
  placeNew,
  planWeek,
  POINTS,
  scoreNight,
  total,
  tryAnother,
  urlKey,
  type Night,
  type PlanCandidate,
  type PlanInput,
  type Point,
} from '@/lib/domain/plan';
import { reasonLine, type WordsCtx } from '@/lib/domain/plan-words';
import type { Meal, Person, PersonChange, Role, VegSwap } from '@/lib/domain/types';
import type { Dinner, Verdict } from '@/lib/domain/verdicts';
import type { Day } from '@/lib/domain/weeks';
import { words } from '@/lib/domain/words';
import { familyOfFive } from '@/lib/fixtures/household';
import {
  almondCurry, chickenBake, chili, eggScramble, falafel, jambalaya, pilaf, PLAN_FACTS, PLAN_MEALS, ratatouille, soup,
} from '@/lib/fixtures/plan';
import { swapPeople } from '@/lib/week/note';

const WEEK: Day[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const TODAY = '2026-11-29';

const freshFoods = (meal: Meal): string[] =>
  meal.ingredients.filter((i) => i.role !== 'pantry').map((i) => words(i.canonical).join(' '));

function cand(meal: Meal, over: Partial<PlanCandidate> = {}): PlanCandidate {
  const facts = PLAN_FACTS[meal.id] ?? { minutes: null, method: null };
  return {
    meal,
    sourceUrl: null,
    regular: false,
    quick: quickReason({ totalMinutes: facts.minutes, method: facts.method, makeAhead: false }),
    minutes: facts.minutes,
    foods: freshFoods(meal),
    isNew: false,
    loved: 0,
    ...over,
  };
}

function newCand(meal: Omit<Meal, 'id'>, url: string, over: Partial<PlanCandidate> = {}): PlanCandidate {
  return cand({ ...meal, id: `new:${urlKey(url)}`, isFavorite: false }, { sourceUrl: url, isNew: true, loved: 4, ...over });
}

type Over = Partial<PlanInput> & { prices?: Record<string, number>; unpriced?: string[] };
type TestInput = PlanInput & { sets: Set<string> };

function input(over: Over = {}): TestInput {
  const { prices = {}, unpriced = [], ...rest } = over;
  const sets = new Set<string>();
  return {
    days: WEEK,
    open: [],
    fixed: [],
    busy: [],
    pool: [],
    people: familyOfFive,
    verdicts: [],
    dinners: [],
    today: TODAY,
    budget: { targetCents: 20000, cushionCents: 2000 },
    fresh: [],
    newCount: 0,
    rejected: {},
    leftOpen: [],
    cost(extra: Meal[]) {
      sets.add(extra.map((m) => m.id).sort().join('|'));
      return { cents: 15000 + extra.reduce((sum, m) => sum + (prices[m.id] ?? 1000), 0), unpriced: new Set(unpriced) };
    },
    ...rest,
    sets,
  };
}

/** An answer from the family of five: `liked` up, then `tried − liked` down, the rest didn't try. */
function verdict(mealId: string, liked: number, tried: number, eatenOn = '2026-10-01'): Verdict {
  const votes = Object.fromEntries(familyOfFive.map((p, i) => [p.id, i < liked ? 'up' : i < tried ? 'down' : 'skip'] as const));
  return { mealId, eatenOn, status: 'answered', votes };
}

const picks = (nights: Night[]): [Day, string][] =>
  nights.map((n) => [n.day, n.kind === 'draft' ? n.mealId : `open:${n.why}`]);
const draft = (nights: Night[], day: Day): Extract<Night, { kind: 'draft' }> => {
  const n = nights.find((x) => x.day === day);
  if (!n || n.kind !== 'draft') throw new Error(`no draft on ${day}`);
  return n;
};
const point = (points: Point[], key: Point['key']): Point | undefined => points.find((p) => p.key === key);
const notFavorite = (m: Meal, id = m.id): Meal => ({ ...m, id, isFavorite: false });

describe('planWeek', () => {
  it('fills every open night and never touches a fixed one', () => {
    const nights = planWeek(input({ open: ['mon', 'wed'], fixed: [{ day: 'sun', meal: ratatouille, sourceUrl: null, foods: [] }], pool: [cand(falafel), cand(pilaf), cand(soup)] }));
    expect(nights.map((n) => [n.day, n.kind])).toEqual([['mon', 'draft'], ['wed', 'draft']]);
  });

  it('never offers a dinner with an allergen, through its swap or a swapped-in food too', () => {
    const people = familyOfFive.map((p) => (p.id === 'daughter-4' ? { ...p, allergies: ['tree nuts'] } : p));
    const swapNuts = { ...jambalaya, id: 'j2', vegSwap: { canonical: 'cashews', amountPerServing: 1, unit: 'oz', role: 'pantry' as const } };
    expect(planWeek(input({ open: ['mon'], people, pool: [cand(almondCurry), cand(swapNuts)] }))).toEqual([{ day: 'mon', kind: 'open', why: 'none_left' }]);
  });

  it('never offers a dinner whose food swapped in for one person has an allergen', () => {
    const people = familyOfFive.map((p) => (p.id === 'son' ? { ...p, allergies: ['tree nuts'] } : p));
    const swapped: Meal = {
      ...falafel,
      id: 'f2',
      personChanges: [{ personId: 'dad', food: 'chickpeas', action: 'swap', swap: { canonical: 'walnuts', amountPerServing: 1, unit: 'oz', role: 'pantry' } }],
    };
    expect(planWeek(input({ open: ['mon'], people, pool: [cand(swapped)] }))).toEqual([{ day: 'mon', kind: 'open', why: 'none_left' }]);
  });
});

describe('the two-week rule and regulars', () => {
  const nineDaysAgo: Dinner[] = [{ mealId: 'soup', date: '2026-11-20' }];

  it('leaves out a dinner had 9 days ago', () => {
    expect(picks(planWeek(input({ open: ['mon'], dinners: nineDaysAgo, pool: [cand(soup)] })))).toEqual([['mon', 'open:none_left']]);
  });

  it('keeps a regular had 9 days ago, rested one whole week', () => {
    const nights = planWeek(input({ open: ['mon'], dinners: nineDaysAgo, pool: [cand(soup, { regular: true })] }));
    expect(picks(nights)).toEqual([['mon', 'soup']]);
    expect(point(draft(nights, 'mon').points, 'regular')).toEqual({ key: 'regular', points: 6 });
    expect(point(draft(nights, 'mon').points, 'rested')).toEqual({ key: 'rested', points: 1, lastHad: '2026-11-20' });
  });

  it('counts this week’s future nights as had', () => {
    expect(picks(planWeek(input({ open: ['mon'], dinners: [{ mealId: 'soup', date: '2026-12-03' }], pool: [cand(soup)] }))))
      .toEqual([['mon', 'open:none_left']]);
  });

  it('lands a regular at most once a week', () => {
    const nights = planWeek(input({ open: ['mon', 'wed', 'fri'], pool: [cand(pilaf, { regular: true }), cand(soup)] }));
    expect(picks(nights)).toEqual([['mon', 'pilaf'], ['wed', 'soup'], ['fri', 'open:none_left']]);
  });

  it('caps rested at eight weeks and gives four for never had', () => {
    const long = scoreNight(cand(soup), 'mon', new Map(), input({ dinners: [{ mealId: 'soup', date: '2026-01-04' }] }));
    expect(point(long, 'rested')).toEqual({ key: 'rested', points: 8, lastHad: '2026-01-04' });
    expect(point(scoreNight(cand(soup), 'mon', new Map(), input()), 'rested')).toEqual({ key: 'rested', points: 4, lastHad: null });
  });
});

describe('verdicts', () => {
  it('leaves out a retired dinner (two answers of 1 of 5 liked)', () => {
    const verdicts = [verdict('soup', 1, 5, '2026-10-01'), verdict('soup', 1, 5, '2026-10-20')];
    expect(inRunning(cand(soup), input({ verdicts }))).toBe(false);
    expect(picks(planWeek(input({ open: ['mon'], verdicts, pool: [cand(soup)] })))).toEqual([['mon', 'open:none_left']]);
  });

  it('5 of 5 liked (+30) beats an unanswered favorite (+12)', () => {
    const nights = planWeek(input({ open: ['mon'], verdicts: [verdict('soup', 5, 5)], pool: [cand(falafel), cand(soup)] }));
    expect(picks(nights)).toEqual([['mon', 'soup']]);
    expect(point(draft(nights, 'mon').points, 'all_liked')).toEqual({ key: 'all_liked', points: 30 });
  });

  it('3 of 5 liked (+20) beats an unanswered favorite', () => {
    const nights = planWeek(input({ open: ['mon'], verdicts: [verdict('soup', 3, 5)], pool: [cand(falafel), cand(soup)] }));
    expect(picks(nights)).toEqual([['mon', 'soup']]);
    expect(point(draft(nights, 'mon').points, 'most_liked')).toEqual({ key: 'most_liked', points: 20 });
  });

  it('an unanswered favorite (+12) beats a favorite whose last answer was 1 of 5 liked', () => {
    const verdicts = [verdict('falafel', 1, 5)];
    const nights = planWeek(input({ open: ['mon'], verdicts, pool: [cand(falafel), cand(soup)] }));
    expect(picks(nights)).toEqual([['mon', 'soup']]);
    expect(point(draft(nights, 'mon').points, 'favorite')).toEqual({ key: 'favorite', points: 12 });
    const pts = scoreNight(cand(falafel), 'mon', new Map(), input({ verdicts }));
    expect(pts.filter((p) => ['all_liked', 'most_liked', 'favorite'].includes(p.key))).toEqual([]);
  });

  it('2 of 4 liked counts as most (+20), even for a meal that is not a favorite', () => {
    const notFav = notFavorite(soup);
    const verdicts = [verdict('soup', 2, 4)];
    expect(inRunning(cand(notFav), input({ verdicts }))).toBe(true);
    expect(point(scoreNight(cand(notFav), 'mon', new Map(), input({ verdicts })), 'most_liked')).toEqual({ key: 'most_liked', points: 20 });
  });

  it('leaves out a meal that is neither a favorite nor liked by most', () => {
    expect(inRunning(cand(notFavorite(soup)), input())).toBe(false);
    expect(inRunning(cand(notFavorite(soup)), input({ verdicts: [verdict('soup', 1, 4)] }))).toBe(false);
  });
});

describe('busy nights', () => {
  it('gives a busy night only something quick, and none_quick when nothing is', () => {
    const nights = planWeek(input({ open: ['mon'], busy: ['mon'], verdicts: [verdict('falafel', 5, 5)], pool: [cand(falafel), cand(chili)] }));
    expect(picks(nights)).toEqual([['mon', 'chili']]);
    expect(point(draft(nights, 'mon').points, 'quick')).toEqual({ key: 'quick', points: 0, quick: 'slow_cooker' });
    expect(picks(planWeek(input({ open: ['mon'], busy: ['mon'], pool: [cand(falafel)] })))).toEqual([['mon', 'open:none_quick']]);
    expect(picks(planWeek(input({ open: ['mon'], busy: ['mon'], pool: [] })))).toEqual([['mon', 'open:none_left']]);
  });

  it('fills busy nights first: pilaf goes to Thursday, soup to Monday', () => {
    const nights = planWeek(input({ open: ['mon', 'thu'], busy: ['thu'], verdicts: [verdict('pilaf', 5, 5)], pool: [cand(pilaf), cand(soup)] }));
    expect(picks(nights)).toEqual([['mon', 'soup'], ['thu', 'pilaf']]);
  });
});

describe('variety', () => {
  const liked = [verdict('soup', 5, 5), verdict('chili', 5, 5)];

  it('never puts the same protein two nights running when there is another choice', () => {
    const nights = planWeek(input({ open: ['mon', 'tue'], verdicts: liked, pool: [cand(soup), cand(chili), cand(falafel)] }));
    expect(picks(nights)).toEqual([['mon', 'chili'], ['tue', 'falafel']]);
  });

  it('still uses the same protein when nothing else is left, and says so', () => {
    const nights = planWeek(input({ open: ['mon', 'tue'], verdicts: liked, pool: [cand(soup), cand(chili)] }));
    expect(picks(nights)).toEqual([['mon', 'chili'], ['tue', 'soup']]);
    expect(point(draft(nights, 'tue').points, 'same_protein')).toEqual({ key: 'same_protein', points: -100, protein: 'beans', side: 'before' });
    expect(point(draft(nights, 'mon').points, 'same_protein')).toEqual({ key: 'same_protein', points: -100, protein: 'beans', side: 'after' });
  });

  it('sets no protein rule from a leftovers night beside it', () => {
    const pool = [cand(chili), cand(falafel)];
    const besideSoup = planWeek(input({ open: ['tue'], verdicts: liked, fixed: [{ day: 'mon', meal: soup, sourceUrl: null, foods: freshFoods(soup) }], pool }));
    expect(picks(besideSoup)).toEqual([['tue', 'falafel']]);
    const besideLeftovers = planWeek(input({ open: ['tue'], verdicts: liked, fixed: [{ day: 'mon', meal: null, sourceUrl: null, foods: [] }], pool }));
    expect(picks(besideLeftovers)).toEqual([['tue', 'chili']]);
    expect(point(draft(besideLeftovers, 'tue').points, 'same_protein')).toBeUndefined();
  });

  it('never compares across the week’s ends', () => {
    const pts = scoreNight(cand(chili), 'sun', new Map(), input({ fixed: [{ day: 'sat', meal: soup, sourceUrl: null, foods: [] }] }));
    expect(point(pts, 'same_protein')).toBeUndefined();
  });

  it('marks the same kind of cooking beside it', () => {
    const pts = scoreNight(cand(falafel), 'mon', new Map([['tue', cand(ratatouille)]]), input());
    expect(point(pts, 'same_cuisine')).toEqual({ key: 'same_cuisine', points: -60, cuisine: 'mediterranean', side: 'after' });
  });
});

describe('shares', () => {
  it('scores shared fresh food, and pantry basics don’t count', () => {
    const fixed = [{ day: 'sun' as Day, meal: ratatouille, sourceUrl: null, foods: freshFoods(ratatouille) }];
    const pts = scoreNight(cand({ ...jambalaya, ingredients: [...jambalaya.ingredients, { canonical: 'olive oil', amount: 1, unit: 'tbsp', role: 'pantry' }] }), 'mon', new Map(), input({ fixed }));
    expect(point(pts, 'shares')).toEqual({ key: 'shares', points: 10, foods: ['bell pepper', 'celery'], day: 'sun' });
  });

  it('caps shares at fifteen and names three foods', () => {
    const many: Meal = { ...ratatouille, id: 'r2' };
    const pts = scoreNight(cand(ratatouille), 'mon', new Map([['wed', cand(many)]]), input());
    expect(point(pts, 'shares')).toEqual({ key: 'shares', points: 15, foods: ['eggplant', 'zucchini', 'bell pepper'], day: 'wed' });
  });
});

describe('won’t eat', () => {
  const people: Person[] = familyOfFive.map((p) => {
    if (p.id === 'dad') return { ...p, dislikes: ['bell pepper', 'celery'] };
    if (p.id === 'son') return { ...p, dislikes: ['celery'] };
    if (p.id === 'daughter-6') return { ...p, dislikes: ['andouille sausage'] };
    return p;
  });

  it('counts each person once, the first two at −8', () => {
    const pts = scoreNight(cand(jambalaya), 'mon', new Map(), input({ people })).filter((p) => p.key === 'wont_eat');
    expect(pts).toEqual([
      { key: 'wont_eat', points: -8, people: ['dad'], foods: ['bell pepper'] },
      { key: 'wont_eat', points: -8, people: ['son'], foods: ['celery'] },
      { key: 'wont_eat', points: 0, people: ['daughter-6'], foods: ['andouille sausage'] },
    ]);
  });

  it('is gone once a change is saved', () => {
    const changed: Meal = {
      ...jambalaya,
      personChanges: [
        { personId: 'son', food: 'celery', action: 'leave_out' },
        { personId: 'daughter-6', food: 'andouille sausage', action: 'leave_out' },
        { personId: 'dad', food: 'bell pepper', action: 'leave_out' },
      ],
    };
    const pts = scoreNight(cand(changed), 'mon', new Map(), input({ people })).filter((p) => p.key === 'wont_eat');
    expect(pts).toEqual([{ key: 'wont_eat', points: -8, people: ['dad'], foods: ['celery'] }]);
  });

  it('is gone once a change is saved, even after the won\'t-eat entry is reworded', () => {
    const reworded = familyOfFive.map((p) => (p.id === 'son' ? { ...p, dislikes: ['celeries'] } : p));
    const changed: Meal = { ...jambalaya, personChanges: [{ personId: 'son', food: 'celery', action: 'leave_out' }] };
    expect(scoreNight(cand(jambalaya), 'mon', new Map(), input({ people: reworded })).filter((p) => p.key === 'wont_eat')).toHaveLength(1);
    expect(scoreNight(cand(changed), 'mon', new Map(), input({ people: reworded })).filter((p) => p.key === 'wont_eat')).toEqual([]);
  });
});

describe('no swap (P10)', () => {
  const bake: Meal = { ...chickenBake, vegSwap: null };
  const bake2: Meal = { ...bake, id: 'chicken-bake-2', name: 'Chicken thigh bake two' };

  it('names the vegetarian with no swap on a meat dinner', () => {
    expect(noSwapPeople(bake, familyOfFive).map((p) => p.id)).toEqual(['mom']);
  });

  it('names nobody when the dinner has a vegetarian swap', () => {
    expect(noSwapPeople(jambalaya, familyOfFive)).toEqual([]);
  });

  it('still names her for a swap the list ignores (on a meat line she is never served)', () => {
    const swapped: Meal = { ...bake, personChanges: [{ personId: 'mom', food: 'boneless chicken thighs', action: 'swap', swap: { canonical: 'tofu', amountPerServing: 0.25, unit: 'lb', role: 'veg_protein' } }] };
    expect(noSwapPeople(swapped, familyOfFive).map((p) => p.id)).toEqual(['mom']);
    const pts = scoreNight(cand(swapped), 'mon', new Map(), input());
    expect(point(pts, 'no_swap')).toEqual({ key: 'no_swap', points: -50, people: ['mom'] });
  });

  it('names nobody once a swap the list honours is saved for her', () => {
    const withPotatoes: Meal = {
      ...bake,
      ingredients: [...bake.ingredients, { canonical: 'potatoes', amount: 2, unit: 'lb', role: 'produce' }],
      personChanges: [{ personId: 'mom', food: 'potatoes', action: 'swap', swap: { canonical: 'tofu', amountPerServing: 0.25, unit: 'lb', role: 'veg_protein' } }],
    };
    expect(noSwapPeople(withPotatoes, familyOfFive)).toEqual([]);
  });

  describe('who a swap covers', () => {
    const swap = (personId: string, food: string, canonical: string, role: Role): PersonChange =>
      ({ personId, food, action: 'swap', swap: { canonical, amountPerServing: 0.25, unit: 'lb', role } });
    const beans: VegSwap = { canonical: 'black beans', amountPerServing: 0.25, unit: 'can', role: 'veg_protein' };
    const withLine = (canonical: string): Meal['ingredients'] =>
      [...bake.ingredients, { canonical, amount: 1, unit: 'lb', role: 'produce' }];
    it.each<[string, Meal, string[]]>([
      ['bake with potatoes, Mom swaps potatoes for tofu', { ...bake, ingredients: withLine('potatoes'), personChanges: [swap('mom', 'potatoes', 'tofu', 'veg_protein')] }, []],
      ['bake with celery, Mom swaps celery for carrots', { ...bake, ingredients: withLine('celery'), personChanges: [swap('mom', 'celery', 'carrots', 'produce')] }, ['mom']],
      ['bake, Mom swaps the chicken for tofu', { ...bake, personChanges: [swap('mom', 'boneless chicken thighs', 'tofu', 'veg_protein')] }, ['mom']],
      ['bake with vegSwap black beans, no changes', { ...bake, vegSwap: beans }, []],
      ['bake with vegSwap black beans, Mom leaves out black beans', { ...bake, vegSwap: beans, personChanges: [{ personId: 'mom', food: 'black beans', action: 'leave_out' }] }, ['mom']],
      ['bake with vegSwap black beans, Mom swaps black beans for halloumi', { ...bake, vegSwap: beans, personChanges: [swap('mom', 'black beans', 'halloumi', 'dairy')] }, []],
    ])('%s', (_, meal, ids) => {
      expect(noSwapPeople(meal, familyOfFive).map((p) => p.id)).toEqual(ids);
    });
  });

  it('names nobody for a pescatarian at a fish dinner', () => {
    const people = familyOfFive.map((p) => (p.id === 'mom' ? { ...p, diet: 'pescatarian' as const } : p));
    const salmon: Meal = { ...bake, id: 'salmon', name: 'Salmon bake', ingredients: [{ canonical: 'salmon fillets', amount: 2, unit: 'lb', role: 'fish' }] };
    expect(noSwapPeople(salmon, people)).toEqual([]);
  });

  it('names nobody for an everyone-vegetarian dinner', () => {
    expect(noSwapPeople({ ...bake, everyoneVegetarian: true }, familyOfFive)).toEqual([]);
  });

  it('matches swapPeople, less anyone with a swap the list honours', () => {
    const people = familyOfFive.map((p) => (p.id === 'son' ? { ...p, diet: 'vegetarian' as const } : p));
    expect(noSwapPeople(bake, people)).toEqual(swapPeople(bake, people));
    // A swap on the chicken is never bought (he is not served chicken), so he is still named.
    const ignored: Meal = { ...bake, personChanges: [{ personId: 'son', food: 'chicken thighs', action: 'swap', swap: { canonical: 'tofu', amountPerServing: 0.25, unit: 'lb', role: 'veg_protein' } }] };
    expect(noSwapPeople(ignored, people)).toEqual(swapPeople(ignored, people));
    expect(noSwapPeople(ignored, people).map((p) => p.id)).toEqual(['mom', 'son']);
    const honoured: Meal = {
      ...bake,
      ingredients: [...bake.ingredients, { canonical: 'potatoes', amount: 2, unit: 'lb', role: 'produce' }],
      personChanges: [{ personId: 'son', food: 'potatoes', action: 'swap', swap: { canonical: 'tofu', amountPerServing: 0.25, unit: 'lb', role: 'veg_protein' } }],
    };
    expect(noSwapPeople(honoured, people)).toEqual(swapPeople(honoured, people).filter((p) => p.id !== 'son'));
  });

  it('counts a fixed no-swap night toward the one-night limit', () => {
    const fixed = [
      { day: 'wed' as Day, meal: falafel, sourceUrl: null, foods: [] },
      { day: 'fri' as Day, meal: falafel, sourceUrl: null, foods: [] },
    ];
    const stew: Meal = { ...falafel, id: 'stew', name: 'Chickpea stew', ingredients: [{ canonical: 'chickpeas', amount: 2, unit: 'can', role: 'veg_protein' }, { canonical: 'spinach', amount: 1, unit: 'bunch', role: 'produce' }] };
    const base = { open: ['thu'] as Day[], verdicts: [verdict('chicken-bake-2', 5, 5)], pool: [cand(bake2), cand(stew)] };
    // On points alone the bake wins Thursday, between two chickpea dinners.
    expect(picks(planWeek(input({ ...base, fixed })))).toEqual([['thu', 'chicken-bake-2']]);
    // With a no-swap dinner already planned on Tuesday, Thursday takes the other choice.
    const withBake = [...fixed, { day: 'tue' as Day, meal: bake, sourceUrl: null, foods: [] }];
    expect(picks(planWeek(input({ ...base, fixed: withBake })))).toEqual([['thu', 'stew']]);
  });

  describe('stricter once a night has a dinner', () => {
    const verdicts = [verdict('chicken-bake', 5, 5), verdict('chicken-bake-2', 5, 5)];
    const night = (day: Day, mealId: string, exhausted = false): Night =>
      (exhausted ? { day, kind: 'draft', mealId, isNew: false, points: [], addsCents: null, exhausted: true }
        : { day, kind: 'draft', mealId, isNew: false, points: [], addsCents: null });

    it('Try another never brings a second no-swap night: it keeps the pick and sets exhausted', () => {
      const base = input({ open: ['mon', 'wed'], verdicts, pool: [cand(bake), cand(bake2), cand(pilaf)] });
      const after = tryAnother(base, [night('mon', 'chicken-bake'), night('wed', 'pilaf')], 'wed');
      expect(picks(after)).toEqual([['mon', 'chicken-bake'], ['wed', 'pilaf']]);
      expect(draft(after, 'wed').exhausted).toBe(true);
    });

    it('the exhausted recheck does not count a no-swap dinner as an alternative', () => {
      const base = input({ open: ['mon', 'wed'], verdicts, pool: [cand(bake), cand(bake2), cand(pilaf)] });
      const after = tryAnother(base, [night('mon', 'chicken-bake'), night('wed', 'pilaf', true)], 'mon');
      // Monday moves to the other bake; the freed bake is no alternative for Wednesday.
      expect(picks(after)).toEqual([['mon', 'chicken-bake-2'], ['wed', 'pilaf']]);
      expect(draft(after, 'wed').exhausted).toBe(true);
    });

    it('budgetPass never trades in a second no-swap night', () => {
      const pricey = cand({ ...pilaf, id: 'pricey', name: 'Pricey pilaf' });
      const base = input({ open: ['mon', 'wed'], verdicts, pool: [cand(bake), cand(bake2), pricey], prices: { pricey: 9000 } });
      const { nights, swapped } = budgetPass(base, [night('mon', 'chicken-bake'), night('wed', 'pricey')], ['mon']);
      expect(swapped).toEqual([]);
      expect(picks(nights)).toEqual([['mon', 'chicken-bake'], ['wed', 'pricey']]);
    });

    it('placeNew never puts a no-swap recipe beside another no-swap night', () => {
      const newBake = newCand({ ...bake }, 'https://example.com/new-bake');
      const base = input({ open: ['mon', 'wed'], verdicts, pool: [cand(bake), cand(pilaf)], fresh: [newBake], newCount: 1 });
      const after = placeNew(base, [night('mon', 'chicken-bake'), night('wed', 'pilaf')]);
      // I1: a no-swap new recipe is never placed over a night that holds a pick, not even another no-swap one.
      expect(picks(after)).toEqual([['mon', 'chicken-bake'], ['wed', 'pilaf']]);
    });
  });

  it('a no-swap dinner loses to any other in-running dinner', () => {
    const nights = planWeek(input({ open: ['mon'], verdicts: [verdict('chicken-bake', 5, 5)], pool: [cand(bake, { regular: true }), cand(pilaf)] }));
    expect(picks(nights)).toEqual([['mon', 'pilaf']]);
    const pts = scoreNight(cand(bake), 'mon', new Map(), input());
    expect(point(pts, 'no_swap')).toEqual({ key: 'no_swap', points: -50, people: ['mom'] });
  });

  it('drafts at most one no-swap night when the other nights have other choices', () => {
    // The chickpea stew sits between two chickpea dinners, so on points alone both bakes would win.
    const stew: Meal = { ...falafel, id: 'stew', name: 'Chickpea stew', ingredients: [{ canonical: 'chickpeas', amount: 2, unit: 'can', role: 'veg_protein' }, { canonical: 'spinach', amount: 1, unit: 'bunch', role: 'produce' }] };
    const fixed = [
      { day: 'sun' as Day, meal: falafel, sourceUrl: null, foods: [] },
      { day: 'tue' as Day, meal: falafel, sourceUrl: null, foods: [] },
      { day: 'thu' as Day, meal: falafel, sourceUrl: null, foods: [] },
    ];
    const verdicts = [verdict('chicken-bake', 5, 5), verdict('chicken-bake-2', 5, 5)];
    const nights = planWeek(input({ open: ['mon', 'wed'], fixed, verdicts, pool: [cand(bake), cand(bake2), cand(stew)] }));
    expect(picks(nights)).toEqual([['mon', 'chicken-bake'], ['wed', 'stew']]);
  });

  it('drafts both when nothing else is left, each naming Mom', () => {
    const verdicts = [verdict('chicken-bake', 5, 5), verdict('chicken-bake-2', 5, 5)];
    const nights = planWeek(input({ open: ['mon', 'wed'], verdicts, pool: [cand(bake), cand(bake2)] }));
    expect(picks(nights)).toEqual([['mon', 'chicken-bake'], ['wed', 'chicken-bake-2']]);
    expect(point(draft(nights, 'mon').points, 'no_swap')).toEqual({ key: 'no_swap', points: -50, people: ['mom'] });
    expect(point(draft(nights, 'wed').points, 'no_swap')).toEqual({ key: 'no_swap', points: -50, people: ['mom'] });
  });
});

describe('money', () => {
  it('charges what the dinner adds', () => {
    const nights = planWeek(input({ open: ['mon'], pool: [cand(falafel)], prices: { falafel: 1300 } }));
    expect(draft(nights, 'mon').addsCents).toBe(1300);
    expect(point(draft(nights, 'mon').points, 'cost')).toEqual({ key: 'cost', points: -4, cents: 1300 });
  });

  it('"as little as possible" minds what a dinner adds three times as much', () => {
    const nights = planWeek(input({ open: ['mon'], pool: [cand(falafel)], prices: { falafel: 1300 }, shopLess: true }));
    expect(point(draft(nights, 'mon').points, 'cost')).toEqual({ key: 'cost', points: -13, cents: 1300 });
  });

  it('gives no amount when the dinner’s own food is unpriced', () => {
    const nights = planWeek(input({ open: ['mon'], pool: [cand(falafel)], unpriced: ['chickpeas'] }));
    expect(draft(nights, 'mon').addsCents).toBeNull();
    expect(point(draft(nights, 'mon').points, 'cost')).toBeUndefined();
  });

  it('marks over budget and over the cushion, never both', () => {
    const over = scoreNight(cand(falafel), 'mon', new Map(), input({ prices: { falafel: 5500 } }));
    expect(point(over, 'over_budget')).toEqual({ key: 'over_budget', points: -10 });
    expect(point(over, 'over_cushion')).toBeUndefined();
    const way = scoreNight(cand(falafel), 'mon', new Map(), input({ prices: { falafel: 7500 } }));
    expect(point(way, 'over_cushion')).toEqual({ key: 'over_cushion', points: -40 });
    expect(point(way, 'over_budget')).toBeUndefined();
  });
});

describe('budgetPass', () => {
  const pricey = ['a', 'b', 'c', 'd', 'e'].map((x) => cand({ ...falafel, id: `pricey-${x}`, name: `Pricey ${x}`, ingredients: [{ canonical: `pricey food ${x}`, amount: 1, unit: 'each', role: 'produce' }] }));
  const cheap = ['a', 'b', 'c', 'd', 'e'].map((x) => cand({ ...falafel, id: `cheap-${x}`, name: `Cheap ${x}`, ingredients: [{ canonical: `cheap food ${x}`, amount: 1, unit: 'each', role: 'produce' }] }));
  const prices = Object.fromEntries(pricey.map((c) => [c.meal.id, 3000]));
  const days: Day[] = ['mon', 'tue', 'wed', 'thu', 'fri'];
  const drafted: Night[] = days.map((day, i) => ({ day, kind: 'draft', mealId: pricey[i].meal.id, isNew: false, points: [], addsCents: null }));
  const base = (): TestInput => input({ open: days, pool: [...pricey, ...cheap], prices });

  it('trades the priciest night for a cheaper one, at most three times', () => {
    const { nights, swapped } = budgetPass(base(), drafted, []);
    expect(swapped).toEqual(['mon', 'tue', 'wed']);
    expect(picks(nights)).toEqual([['mon', 'cheap-a'], ['tue', 'cheap-b'], ['wed', 'cheap-c'], ['thu', 'pricey-d'], ['fri', 'pricey-e']]);
    expect(draft(nights, 'mon').addsCents).toBe(1000);
    expect(draft(nights, 'thu').addsCents).toBe(3000);
  });

  it('never touches a frozen day, and reports the swapped days', () => {
    const { nights, swapped } = budgetPass(base(), drafted, ['mon', 'wed']);
    expect(swapped).toEqual(['tue', 'thu', 'fri']);
    expect(draft(nights, 'mon').mealId).toBe('pricey-a');
    expect(draft(nights, 'wed').mealId).toBe('pricey-c');
  });

  it('does nothing while the week is within the cushion', () => {
    const { swapped } = budgetPass(input({ open: days, pool: [...pricey, ...cheap] }), drafted, []);
    expect(swapped).toEqual([]);
  });

  it('gives the same picks when the week is already past the cushion with no drafts, every candidate at −40', () => {
    const pool = [cand(falafel), cand(pilaf), cand(soup), cand(chili), cand(ratatouille)];
    const open: Day[] = ['mon', 'tue', 'wed'];
    const plain = planWeek(input({ open, pool }));
    const broke = planWeek(input({ open, pool, budget: { targetCents: 10000, cushionCents: 2000 } }));
    expect(picks(broke)).toEqual(picks(plain));
    expect(picks(planWeek(input({ open, pool, budget: { targetCents: 10000, cushionCents: 2000 } })))).toEqual(picks(broke));
    for (const n of broke) expect(point((n as Extract<Night, { kind: 'draft' }>).points, 'over_cushion')).toEqual({ key: 'over_cushion', points: -40 });
  });
});

describe('new recipes', () => {
  const lentil = newCand({ name: 'Red lentil soup', baseServings: 4, ingredients: [{ canonical: 'red lentils', amount: 1, unit: 'cup', role: 'veg_protein' }, { canonical: 'carrots', amount: 2, unit: 'each', role: 'produce' }], vegSwap: null, everyoneVegetarian: false, isFavorite: false }, 'https://example.com/red-lentil-soup');
  const quickLentil = { ...lentil, quick: 'minutes' as const, minutes: 20 };
  const verdicts = [verdict('soup', 5, 5), verdict('falafel', 3, 5)];
  const pool = [cand(pilaf), cand(soup), cand(falafel)];
  const open: Day[] = ['mon', 'tue', 'wed'];

  it('goes on the weakest free night, never on a busy night unless quick', () => {
    const nights = planWeek(input({ open, busy: ['tue'], verdicts, pool, fresh: [lentil], newCount: 1 }));
    expect(picks(nights)).toEqual([['mon', 'soup'], ['tue', 'pilaf'], ['wed', lentil.meal.id]]);
    expect(draft(nights, 'wed').isNew).toBe(true);
    expect(point(draft(nights, 'wed').points, 'new')).toEqual({ key: 'new', points: 18 });
    const fast = planWeek(input({ open, busy: ['tue'], verdicts, pool, fresh: [quickLentil], newCount: 1 }));
    expect(picks(fast)).toEqual([['mon', 'soup'], ['tue', lentil.meal.id], ['wed', 'falafel']]);
  });

  it('placeNew leaves frozen nights alone, and with every night frozen changes nothing', () => {
    const base = input({ open, verdicts, pool, fresh: [lentil], newCount: 1 });
    const nights = planWeek({ ...base, fresh: [], newCount: 0 });
    const newDay = (ns: Night[]): Day | undefined => ns.find((n) => n.kind === 'draft' && n.isNew)?.day;
    const free = newDay(placeNew(base, nights));
    expect(free).toBeDefined();
    const frozen = placeNew(base, nights, [free as Day]);
    expect(newDay(frozen)).toBeDefined();
    expect(newDay(frozen)).not.toBe(free);
    expect(draft(frozen, free as Day).mealId).toBe(draft(nights, free as Day).mealId);
    expect(placeNew(base, nights, ['mon', 'tue', 'wed'])).toEqual(nights);
  });

  it('places none when newCount is 0 or fresh is empty', () => {
    const none = picks(planWeek(input({ open, busy: ['tue'], verdicts, pool })));
    expect(picks(planWeek(input({ open, busy: ['tue'], verdicts, pool, fresh: [lentil], newCount: 0 })))).toEqual(none);
    expect(picks(planWeek(input({ open, busy: ['tue'], verdicts, pool, fresh: [], newCount: 2 })))).toEqual(none);
  });

  it('never places a new recipe with an allergen', () => {
    const people = familyOfFive.map((p) => (p.id === 'son' ? { ...p, allergies: ['tree nuts'] } : p));
    const nutty = newCand({ ...almondCurry }, 'https://example.com/almond-curry');
    const nights = planWeek(input({ open, verdicts, pool, people, fresh: [nutty], newCount: 1 }));
    expect(nights.some((n) => n.kind === 'draft' && n.isNew)).toBe(false);
    expect(placeNew(input({ open, verdicts, pool, people, fresh: [nutty], newCount: 1 }), nights)).toEqual(nights);
  });

  it('leaves out a new recipe already planned under another spelling of its link', () => {
    const saved: Meal = { ...notFavorite(soup, 'saved-lentil'), name: 'Red lentil soup' };
    const fixed = [{ day: 'sun' as Day, meal: saved, sourceUrl: 'https://Example.com/red-lentil-soup/', foods: [] }];
    const again = newCand({ ...lentil.meal }, 'https://example.com/red-lentil-soup#comments');
    expect(urlKey('https://Example.com/red-lentil-soup/')).toBe(urlKey('https://example.com/red-lentil-soup#comments'));
    expect(inRunning(again, input({ fixed }))).toBe(false);
    const nights = planWeek(input({ open, verdicts, pool, fixed, fresh: [again], newCount: 1 }));
    expect(nights.some((n) => n.kind === 'draft' && n.isNew)).toBe(false);
  });

  it('never puts a new recipe on a kept night', () => {
    const keptVerdicts = [verdict('soup', 5, 5)];
    const kept: Night[] = [{ day: 'wed', kind: 'draft', mealId: 'falafel', isNew: false, points: [], addsCents: null }];
    const nights = planWeek(input({ open: ['mon', 'wed'], verdicts: keptVerdicts, pool: [cand(soup), cand(falafel)], fresh: [lentil], newCount: 1 }), kept);
    expect(picks(nights)).toEqual([['mon', lentil.meal.id], ['wed', 'falafel']]);
  });

  it('places a meatless or swappable new recipe before one with no swap for Mom', () => {
    const noSwapNew = newCand({ ...chickenBake, vegSwap: null, name: 'Loved chicken bake' }, 'https://example.com/loved-bake', { loved: 5 });
    const nights = planWeek(input({ open, verdicts, pool, fresh: [noSwapNew, lentil], newCount: 1 }));
    expect(nights.filter((n) => n.kind === 'draft' && n.isNew).map((n) => (n as { mealId: string }).mealId)).toEqual([lentil.meal.id]);
  });

  it('a no-swap new recipe is never placed while the night has a pick', () => {
    const noSwapNew = newCand({ ...chickenBake, vegSwap: null, name: 'New chicken bake' }, 'https://example.com/new-bake');
    const base = input({ open: ['mon', 'tue'], verdicts, pool, fresh: [noSwapNew], newCount: 1 });
    const nights = planWeek(base);
    expect(nights.some((n) => n.kind === 'draft' && n.isNew)).toBe(false);
    expect(nights.some((n) => n.kind === 'draft' && point(n.points, 'no_swap'))).toBe(false);
    const saved = planWeek({ ...base, fresh: [], newCount: 0 });
    expect(placeNew(base, saved)).toEqual(saved);
  });

  it('places one recipe per night, up to newCount', () => {
    const second = newCand({ ...lentil.meal, name: 'Black bean tacos' }, 'https://example.com/tacos');
    const nights = planWeek(input({ open, verdicts, pool, fresh: [lentil, second], newCount: 2 }));
    expect(nights.filter((n) => n.kind === 'draft' && n.isNew).map((n) => (n as { mealId: string }).mealId).sort())
      .toEqual([lentil.meal.id, second.meal.id].sort());
  });
});

describe('urlKey', () => {
  it.each([
    ['https://Example.COM/Soup/', 'https://example.com/Soup'],
    ['https://example.com/soup#step-2', 'https://example.com/soup'],
    ['https://example.com/soup/?id=4', 'https://example.com/soup/?id=4'],
    ['https://example.com/', 'https://example.com'],
    ['not a link/', 'not a link'],
    ['http://example.com/soup', 'https://example.com/soup'],
    ['https://www.example.com/soup', 'https://example.com/soup'],
    ['http://WWW.Example.com/Soup/#top', 'https://example.com/Soup'],
  ])('%s → %s', (url, key) => {
    expect(urlKey(url)).toBe(key);
  });
});

describe('try another and keep', () => {
  const verdicts = [verdict('soup', 5, 5), verdict('falafel', 5, 5), verdict('ratatouille', 3, 5)];
  const pool = [cand(soup), cand(falafel), cand(ratatouille), cand(eggScramble)];

  it('changes only that night and never brings back a passed-over dinner', () => {
    const base = input({ open: ['mon', 'wed'], verdicts, pool });
    const first = planWeek(base);
    expect(picks(first)).toEqual([['mon', 'falafel'], ['wed', 'soup']]);
    const second = tryAnother(base, first, 'mon');
    expect(picks(second)).toEqual([['mon', 'ratatouille'], ['wed', 'soup']]);
    const third = tryAnother(input({ open: ['mon', 'wed'], verdicts, pool, rejected: { mon: ['falafel'] } }), second, 'mon');
    expect(picks(third)).toEqual([['mon', 'egg-scramble'], ['wed', 'soup']]);
  });

  it('keeps the pick with exhausted when nothing is left, and clears it once another night frees a dinner', () => {
    const quickPool = [cand(pilaf), cand(chili), cand(falafel)];
    const quickVerdicts = [verdict('pilaf', 5, 5), verdict('chili', 5, 5)];
    const base = input({ open: ['mon', 'tue'], busy: ['mon'], verdicts: quickVerdicts, pool: quickPool });
    const first = planWeek(base);
    expect(picks(first)).toEqual([['mon', 'pilaf'], ['tue', 'chili']]);
    const stuck = tryAnother(base, first, 'mon');
    expect(picks(stuck)).toEqual([['mon', 'pilaf'], ['tue', 'chili']]);
    expect(draft(stuck, 'mon').exhausted).toBe(true);
    const after = tryAnother(input({ open: ['mon', 'tue'], busy: ['mon'], verdicts: quickVerdicts, pool: quickPool, rejected: { mon: ['pilaf'] } }), stuck, 'tue');
    expect(picks(after)).toEqual([['mon', 'pilaf'], ['tue', 'falafel']]);
    expect(draft(after, 'mon').exhausted).toBeUndefined();
  });

  it('lets a new-recipe night re-pick an unused fresh recipe or a saved meal', () => {
    const fresh = [1, 2].map((n) => newCand({ ...soup, name: `New soup ${n}`, ingredients: [{ canonical: `new food ${n}`, amount: 1, unit: 'each', role: 'produce' }] }, `https://example.com/new-${n}`));
    const base = input({ open: ['mon'], verdicts, pool: [cand(soup)], fresh, newCount: 1 });
    const first = planWeek(base);
    expect(picks(first)).toEqual([['mon', fresh[0].meal.id]]);
    const second = tryAnother(base, first, 'mon');
    expect(draft(second, 'mon').mealId).toBe('soup');
    // With soup passed over too, the other fresh recipe comes up.
    const third = tryAnother(input({ open: ['mon'], verdicts, pool: [cand(soup)], fresh, newCount: 1, rejected: { mon: ['soup'] } }), first, 'mon');
    expect(draft(third, 'mon').mealId).toBe(fresh[1].meal.id);
    expect(draft(third, 'mon').isNew).toBe(true);
  });

  it('keeps a night left open open', () => {
    const base = input({ open: ['mon', 'wed'], verdicts, pool, leftOpen: ['mon'] });
    const nights = planWeek(base);
    expect(nights[0]).toEqual({ day: 'mon', kind: 'open', why: 'chosen' });
    expect(planWeek(base, nights)[0]).toEqual({ day: 'mon', kind: 'open', why: 'chosen' });
    expect(picks(nights)).toEqual([['mon', 'open:chosen'], ['wed', 'falafel']]);
    // Once it is no longer left open, it is filled again; Wednesday's kept pick stays.
    expect(picks(planWeek(input({ open: ['mon', 'wed'], verdicts, pool }), nights))).toEqual([['mon', 'soup'], ['wed', 'falafel']]);
  });

  it('keeps a kept night, drops one whose day got planned, re-picks one whose meal gained an allergen', () => {
    const first = planWeek(input({ open: ['mon', 'wed'], verdicts, pool }));
    expect(picks(first)).toEqual([['mon', 'falafel'], ['wed', 'soup']]);
    // A better dinner arrives: kept nights stay.
    const better = cand(jambalaya);
    const kept = planWeek(input({ open: ['mon', 'wed'], verdicts: [...verdicts, verdict('jambalaya', 5, 5)], pool: [better, ...pool] }), first);
    expect(picks(kept)).toEqual([['mon', 'falafel'], ['wed', 'soup']]);
    // Wednesday got planned on the other phone.
    const planned = planWeek(input({ open: ['mon'], fixed: [{ day: 'wed', meal: ratatouille, sourceUrl: null, foods: [] }], verdicts, pool }), first);
    expect(picks(planned)).toEqual([['mon', 'falafel']]);
    // Dad is now allergic to chickpeas: Monday's falafel is re-picked, Wednesday stays.
    const people = familyOfFive.map((p) => (p.id === 'dad' ? { ...p, allergies: ['chickpeas'] } : p));
    const repicked = planWeek(input({ open: ['mon', 'wed'], verdicts, pool, people }), first);
    expect(picks(repicked)).toEqual([['mon', 'ratatouille'], ['wed', 'soup']]);
  });
});

describe('cost is asked sparingly', () => {
  it('prices at most 80 distinct sets for a 40-meal pool over seven nights', () => {
    const pool = Array.from({ length: 40 }, (_, i) => cand({
      ...pilaf,
      id: `m${String(i).padStart(2, '0')}`,
      name: `Meal ${String(i).padStart(2, '0')}`,
      ingredients: [{ canonical: `food ${i}`, amount: 1, unit: 'each', role: 'produce' }],
    }));
    const i = input({ open: WEEK, pool });
    const nights = planWeek(i);
    expect(nights.filter((n) => n.kind === 'draft')).toHaveLength(7);
    expect(i.sets.size).toBeLessThanOrEqual(80);
  });
});

describe('edges', () => {
  it('gives the same output for the same input', () => {
    const make = (): TestInput => input({ open: ['mon', 'tue', 'wed', 'thu'], busy: ['tue'], pool: PLAN_MEALS.map((m) => cand(m)) });
    expect(planWeek(make())).toEqual(planWeek(make()));
  });

  it('gives [] for empty input and none_left for an open night with an empty pool', () => {
    expect(planWeek(input({ days: [] }))).toEqual([]);
    expect(planWeek(input())).toEqual([]);
    expect(planWeek(input({ open: ['mon'] }))).toEqual([{ day: 'mon', kind: 'open', why: 'none_left' }]);
  });

  it('adds up points', () => {
    expect(total([])).toBe(0);
    expect(total([{ key: 'regular', points: 6 }, { key: 'no_swap', points: POINTS.noSwap }])).toBe(-44);
  });
});

describe('use it up', () => {
  const zucchiniOnly = (m: Meal): string[] => (m.ingredients.some((i) => i.canonical === 'zucchini') ? ['zucchini'] : []);
  const usesZucchini = (m: Meal): string[] => (m.id === 'ratatouille' ? ['zucchini'] : []);
  const zucchiniPasta: Meal = {
    ...pilaf,
    id: 'zucchini-pasta',
    name: 'Zucchini pasta',
    ingredients: [
      { canonical: 'zucchini', amount: 2, unit: 'each', role: 'produce' },
      { canonical: 'pasta', amount: 1, unit: 'lb', role: 'pantry' },
    ],
  };
  const wordsCtx = (day: Day): WordsCtx => ({
    day, people: familyOfFive, verdict: null, lastHad: null, minutes: null, loved: null, drafted: 1, priciest: false,
  });

  it('favours a dinner that uses up a food: ratatouille over pilaf, which wins the tie without it', () => {
    const pool = [cand(ratatouille), cand(pilaf)];
    expect(picks(planWeek(input({ open: ['mon'], pool, usesUp: usesZucchini })))).toEqual([['mon', 'ratatouille']]);
    expect(picks(planWeek(input({ open: ['mon'], pool })))).toEqual([['mon', 'pilaf']]);
  });

  it('reads eight points and names the food, after shares', () => {
    const nights = planWeek(input({ open: ['mon'], pool: [cand(ratatouille), cand(pilaf)], usesUp: usesZucchini }));
    const pts = draft(nights, 'mon').points;
    expect(point(pts, 'use_up')).toEqual({ key: 'use_up', points: 8, foods: ['zucchini'] });
    const fixed = [{ day: 'wed' as Day, meal: jambalaya, sourceUrl: null, foods: freshFoods(jambalaya) }];
    const withShares = scoreNight(cand(ratatouille), 'mon', new Map(), input({ fixed, usesUp: usesZucchini }));
    expect(withShares.findIndex((p) => p.key === 'use_up')).toBe(withShares.findIndex((p) => p.key === 'shares') + 1);
  });

  it('caps at sixteen for three foods', () => {
    const pts = scoreNight(cand(ratatouille), 'mon', new Map(), input({ usesUp: () => ['zucchini', 'eggplant', 'brie'] }));
    expect(point(pts, 'use_up')).toEqual({ key: 'use_up', points: 16, foods: ['zucchini', 'eggplant', 'brie'] });
  });

  it('"as little as possible": using what is there beats a dinner everyone liked, and three foods beat one', () => {
    const pool = [cand(ratatouille), cand(pilaf)];
    const verdicts: Verdict[] = [{ mealId: pilaf.id, eatenOn: '2026-10-01', status: 'answered', votes: { mom: 'up', dad: 'up' } }];
    const both = { open: ['mon'] as Day[], pool, verdicts, usesUp: usesZucchini };
    expect(picks(planWeek(input(both)))).toEqual([['mon', 'pilaf']]);
    expect(picks(planWeek(input({ ...both, shopLess: true })))).toEqual([['mon', 'ratatouille']]);
    const pts = (foods: string[]) => point(scoreNight(cand(ratatouille), 'mon', new Map(), input({ shopLess: true, usesUp: () => foods })), 'use_up')?.points;
    expect([pts(['a']), pts(['a', 'b', 'c']), pts(['a', 'b', 'c', 'd'])]).toEqual([30, 90, 90]);
  });

  it('gives a new recipe the point too', () => {
    const fresh = newCand({ ...zucchiniPasta }, 'https://example.com/zucchini-pasta');
    const pts = scoreNight(fresh, 'mon', new Map(), input({ usesUp: zucchiniOnly }));
    expect(point(pts, 'use_up')).toEqual({ key: 'use_up', points: 8, foods: ['zucchini'] });
  });

  it('counts a food once a week: of two zucchini dinners, only Monday’s carries it', () => {
    const pool = [cand(ratatouille), cand(zucchiniPasta)];
    const nights = planWeek(input({ open: ['mon', 'wed'], pool, usesUp: zucchiniOnly }));
    expect(nights.map((n) => n.kind)).toEqual(['draft', 'draft']);
    expect(point(draft(nights, 'mon').points, 'use_up')).toEqual({ key: 'use_up', points: 8, foods: ['zucchini'] });
    expect(point(draft(nights, 'wed').points, 'use_up')).toBeUndefined();
  });

  it('a busy night drafted first still gives way to an earlier night that uses the food', () => {
    const pool = [cand(ratatouille), cand(zucchiniPasta, { quick: 'minutes' })];
    const nights = planWeek(input({ open: ['mon', 'thu'], busy: ['thu'], pool, usesUp: zucchiniOnly }));
    expect(picks(nights)).toEqual([['mon', 'ratatouille'], ['thu', 'zucchini-pasta']]);
    expect(point(draft(nights, 'mon').points, 'use_up')).toEqual({ key: 'use_up', points: 8, foods: ['zucchini'] });
    expect(point(draft(nights, 'thu').points, 'use_up')).toBeUndefined();
  });

  it('a fixed night takes the food: ratatouille on Sunday leaves no drafted dinner the point', () => {
    const fixed = [{ day: 'sun' as Day, meal: ratatouille, sourceUrl: null, foods: freshFoods(ratatouille) }];
    const nights = planWeek(input({ open: ['wed', 'fri'], fixed, pool: [cand(zucchiniPasta), cand(pilaf)], usesUp: zucchiniOnly }));
    // Both open nights are drafted, so the loop below always has something to check.
    expect(nights.filter((n) => n.kind === 'draft').map((n) => n.day)).toEqual(['wed', 'fri']);
    for (const n of nights) {
      if (n.kind !== 'draft') continue;
      expect(point(n.points, 'use_up')).toBeUndefined();
      expect(reasonLine(n.points, wordsCtx(n.day))).not.toMatch(/Uses up/);
    }
    const alone = planWeek(input({ open: ['wed'], fixed: [], pool: [cand(zucchiniPasta)], usesUp: zucchiniOnly }));
    expect(point(draft(alone, 'wed').points, 'use_up')).toEqual({ key: 'use_up', points: 8, foods: ['zucchini'] });
  });

  it('a fixed night before today takes nothing: Monday’s spinach is eaten, Wednesday on gets the point', () => {
    const spinach = (id: string, name: string): Meal => ({
      ...pilaf, id, name, ingredients: [{ canonical: 'spinach', amount: 1, unit: 'bag', role: 'produce' }, { canonical: 'quinoa', amount: 1, unit: 'cup', role: 'pantry' }],
    });
    const usesSpinach = (m: Meal): string[] => (m.ingredients.some((i) => i.canonical === 'spinach') ? ['spinach'] : []);
    const fixed = [{ day: 'mon' as Day, meal: spinach('spinach-mon', 'Spinach bake'), sourceUrl: null, foods: ['spinach'] }];
    const nights = planWeek(input({
      today: '2026-12-02', pastNights: ['sun', 'mon', 'tue'], open: ['wed', 'thu'], fixed,
      pool: [cand(spinach('spinach-pie', 'Spinach pie')), cand(pilaf)], usesUp: usesSpinach,
    }));
    expect(picks(nights)).toEqual([['wed', 'spinach-pie'], ['thu', 'pilaf']]);
    expect(point(draft(nights, 'wed').points, 'use_up')).toEqual({ key: 'use_up', points: 8, foods: ['spinach'] });
    const todayOn = planWeek(input({
      today: '2026-12-02', pastNights: ['sun'], open: ['wed', 'thu'], fixed,
      pool: [cand(spinach('spinach-pie', 'Spinach pie')), cand(pilaf)], usesUp: usesSpinach,
    }));
    expect(point(draft(todayOn, 'wed').points, 'use_up')).toBeUndefined();
  });

  it('a fixed night that uses none of the foods takes nothing, and a leftovers night takes nothing', () => {
    const fixed = [
      { day: 'sun' as Day, meal: pilaf, sourceUrl: null, foods: freshFoods(pilaf) },
      { day: 'tue' as Day, meal: null, sourceUrl: null, foods: [] },
    ];
    const pts = scoreNight(cand(ratatouille), 'wed', new Map(), input({ fixed, usesUp: zucchiniOnly }));
    expect(point(pts, 'use_up')).toEqual({ key: 'use_up', points: 8, foods: ['zucchini'] });
  });

  it('never drafts an allergen dinner, however much it uses up', () => {
    const people = familyOfFive.map((p) => (p.id === 'daughter-4' ? { ...p, allergies: ['brie'] } : p));
    const every = (m: Meal): string[] => m.ingredients.map((i) => i.canonical);
    expect(planWeek(input({ open: ['mon'], people, pool: [cand(ratatouille)], usesUp: every })))
      .toEqual([{ day: 'mon', kind: 'open', why: 'none_left' }]);
    expect(picks(planWeek(input({ open: ['mon'], people, pool: [cand(ratatouille), cand(pilaf)], usesUp: every }))))
      .toEqual([['mon', 'pilaf']]);
  });

  it('asks usesUp once per meal', () => {
    let calls = 0;
    const counted = (m: Meal): string[] => { calls++; return zucchiniOnly(m); };
    const pool = [cand(ratatouille), cand(zucchiniPasta), cand(pilaf), cand(soup)];
    planWeek(input({ open: ['mon', 'wed', 'fri'], pool, usesUp: counted }));
    expect(calls).toBeLessThanOrEqual(pool.length);
  });

  it('scores nothing when usesUp is absent or finds nothing', () => {
    expect(point(scoreNight(cand(ratatouille), 'mon', new Map(), input()), 'use_up')).toBeUndefined();
    expect(point(scoreNight(cand(ratatouille), 'mon', new Map(), input({ usesUp: () => [] })), 'use_up')).toBeUndefined();
  });
});

describe('what’s on sale', () => {
  const chickenOnSale = (m: Meal): string[] => (m.ingredients.some((i) => i.canonical.endsWith('chicken thighs')) ? ['chicken thighs'] : []);
  const eggplantOnSale = (m: Meal): string[] => (m.id === 'ratatouille' ? ['eggplant'] : []);
  const bake: Meal = { ...chickenBake, vegSwap: null };
  const bake2: Meal = { ...bake, id: 'chicken-bake-2', name: 'Chicken thigh bake two' };

  it('gives four points to a dinner that uses a sale food, and names it', () => {
    const pts = scoreNight(cand(jambalaya), 'mon', new Map(), input({ onSale: chickenOnSale }));
    expect(point(pts, 'sale')).toEqual({ key: 'sale', points: 4, foods: ['chicken thighs'] });
  });

  it('caps at eight for three foods', () => {
    const pts = scoreNight(cand(jambalaya), 'mon', new Map(), input({ onSale: () => ['chicken thighs', 'bell pepper', 'celery'] }));
    expect(point(pts, 'sale')).toEqual({ key: 'sale', points: 8, foods: ['chicken thighs', 'bell pepper', 'celery'] });
  });

  it('sits after the use-it-up point', () => {
    const pts = scoreNight(cand(ratatouille), 'mon', new Map(), input({ usesUp: () => ['zucchini'], onSale: eggplantOnSale }));
    expect(pts.findIndex((p) => p.key === 'sale')).toBe(pts.findIndex((p) => p.key === 'use_up') + 1);
  });

  it('of two equal dinners, drafts the one on sale: ratatouille over pilaf, which wins the tie without it', () => {
    const pool = [cand(ratatouille), cand(pilaf)];
    expect(picks(planWeek(input({ open: ['mon'], pool, onSale: eggplantOnSale })))).toEqual([['mon', 'ratatouille']]);
    expect(picks(planWeek(input({ open: ['mon'], pool })))).toEqual([['mon', 'pilaf']]);
  });

  it('applies to every dinner that uses a sale food, not once a week', () => {
    const both = (m: Meal): string[] => (m.id === 'ratatouille' || m.id === 'pilaf' ? ['eggplant'] : []);
    const nights = planWeek(input({ open: ['mon', 'wed'], pool: [cand(ratatouille), cand(pilaf)], onSale: both }));
    expect(point(draft(nights, 'mon').points, 'sale')).toEqual({ key: 'sale', points: 4, foods: ['eggplant'] });
    expect(point(draft(nights, 'wed').points, 'sale')).toEqual({ key: 'sale', points: 4, foods: ['eggplant'] });
  });

  it('never drafts an allergen dinner, however much of it is on sale', () => {
    const people = familyOfFive.map((p) => (p.id === 'daughter-4' ? { ...p, allergies: ['brie'] } : p));
    const every = (m: Meal): string[] => m.ingredients.map((i) => i.canonical);
    expect(planWeek(input({ open: ['mon'], people, pool: [cand(ratatouille)], onSale: every })))
      .toEqual([{ day: 'mon', kind: 'open', why: 'none_left' }]);
    expect(picks(planWeek(input({ open: ['mon'], people, pool: [cand(ratatouille), cand(pilaf)], onSale: every }))))
      .toEqual([['mon', 'pilaf']]);
  });

  it('P10: a no-swap dinner on sale keeps its −50, and the week still holds at most one no-swap night', () => {
    const verdicts = [verdict('chicken-bake', 5, 5), verdict('chicken-bake-2', 5, 5)];
    const pts = scoreNight(cand(bake), 'mon', new Map(), input({ onSale: chickenOnSale }));
    expect(point(pts, 'no_swap')).toEqual({ key: 'no_swap', points: -50, people: ['mom'] });
    expect(point(pts, 'sale')).toEqual({ key: 'sale', points: 4, foods: ['chicken thighs'] });
    const stew: Meal = { ...falafel, id: 'stew', name: 'Chickpea stew', ingredients: [{ canonical: 'chickpeas', amount: 2, unit: 'can', role: 'veg_protein' }, { canonical: 'spinach', amount: 1, unit: 'bunch', role: 'produce' }] };
    const fixed = [
      { day: 'sun' as Day, meal: falafel, sourceUrl: null, foods: [] },
      { day: 'tue' as Day, meal: falafel, sourceUrl: null, foods: [] },
      { day: 'thu' as Day, meal: falafel, sourceUrl: null, foods: [] },
    ];
    const nights = planWeek(input({ open: ['mon', 'wed'], fixed, verdicts, pool: [cand(bake), cand(bake2), cand(stew)], onSale: chickenOnSale }));
    expect(picks(nights)).toEqual([['mon', 'chicken-bake'], ['wed', 'stew']]);
    expect(nights.filter((n) => n.kind === 'draft' && point(n.points, 'no_swap'))).toHaveLength(1);
  });

  it('P10: a no-swap dinner on sale still loses to an in-running dinner with a swap', () => {
    const nights = planWeek(input({ open: ['mon'], verdicts: [verdict('chicken-bake', 5, 5)], pool: [cand(bake, { regular: true }), cand(pilaf)], onSale: chickenOnSale }));
    expect(picks(nights)).toEqual([['mon', 'pilaf']]);
  });

  it('P4: the budget pass still trades only untouched nights, at most three, whatever is on sale', () => {
    const pricey = ['a', 'b', 'c', 'd', 'e'].map((x) => cand({ ...falafel, id: `pricey-${x}`, name: `Pricey ${x}`, ingredients: [{ canonical: `pricey food ${x}`, amount: 1, unit: 'each', role: 'produce' }] }));
    const cheap = ['a', 'b', 'c', 'd', 'e'].map((x) => cand({ ...falafel, id: `cheap-${x}`, name: `Cheap ${x}`, ingredients: [{ canonical: `cheap food ${x}`, amount: 1, unit: 'each', role: 'produce' }] }));
    const prices = Object.fromEntries(pricey.map((c) => [c.meal.id, 3000]));
    const days: Day[] = ['mon', 'tue', 'wed', 'thu', 'fri'];
    const drafted: Night[] = days.map((day, i) => ({ day, kind: 'draft', mealId: pricey[i].meal.id, isNew: false, points: [], addsCents: null }));
    const everyPricey = (m: Meal): string[] => (m.id.startsWith('pricey') ? ['a', 'b', 'c'] : []);
    const base = input({ open: days, pool: [...pricey, ...cheap], prices, onSale: everyPricey });
    const { nights, swapped } = budgetPass(base, drafted, ['mon', 'wed']);
    expect(swapped).toEqual(['tue', 'thu', 'fri']);
    expect(draft(nights, 'mon').mealId).toBe('pricey-a');
    expect(draft(nights, 'wed').mealId).toBe('pricey-c');
  });

  it('never touches a night already planned: only open nights come back, and a fixed dinner on sale stays fixed', () => {
    const fixed = [{ day: 'sun' as Day, meal: jambalaya, sourceUrl: null, foods: freshFoods(jambalaya) }];
    const nights = planWeek(input({ open: ['mon', 'wed'], fixed, pool: [cand(jambalaya), cand(pilaf), cand(soup)], onSale: chickenOnSale }));
    expect(nights.map((n) => n.day)).toEqual(['mon', 'wed']);
    expect(nights.some((n) => n.kind === 'draft' && n.mealId === 'jambalaya')).toBe(false);
  });

  it('asks onSale once per meal', () => {
    let calls = 0;
    const counted = (m: Meal): string[] => { calls++; return eggplantOnSale(m); };
    const pool = [cand(ratatouille), cand(pilaf), cand(soup), cand(falafel)];
    planWeek(input({ open: ['mon', 'wed', 'fri'], pool, onSale: counted }));
    expect(calls).toBeLessThanOrEqual(pool.length);
  });

  it('without onSale (or with nothing found) every pick and point is as before', () => {
    const pool = [cand(falafel), cand(pilaf), cand(soup), cand(chili), cand(ratatouille), cand(jambalaya)];
    const open: Day[] = ['mon', 'tue', 'wed', 'thu'];
    const plain = planWeek(input({ open, pool }));
    expect(planWeek(input({ open, pool, onSale: () => [] }))).toEqual(plain);
    for (const n of plain) if (n.kind === 'draft') expect(point(n.points, 'sale')).toBeUndefined();
  });
});
