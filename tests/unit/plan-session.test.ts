import { describe, expect, it } from 'vitest';
import type { RecipeDraft } from '@/lib/ai/schemas';
import { quickReason } from '@/lib/domain/busy';
import type { Night, PlanBase, PlanCandidate } from '@/lib/domain/plan';
import type { Meal } from '@/lib/domain/types';
import type { Verdict } from '@/lib/domain/verdicts';
import type { Day } from '@/lib/domain/weeks';
import { familyOfFive } from '@/lib/fixtures/household';
import { chili, eggScramble, falafel, jambalaya, pilaf, PLAN_FACTS, ratatouille, soup } from '@/lib/fixtures/plan';
import { freshFoods } from '@/lib/plan/inputs';
import type { RecipeOption } from '@/lib/recipes/search/provider';
import { canUse, FINDING_MS, inputOf, step, toStored, type FreshEntry, type Session, type SessionEvent } from '@/lib/plan/session';

const WEEK: Day[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const TODAY = '2026-11-29';
const OPEN: Day[] = ['mon', 'tue', 'wed', 'thu'];

function cand(meal: Meal): PlanCandidate {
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
  };
}

const all = (mealId: string): Verdict => ({
  mealId, eatenOn: '2026-10-01', status: 'answered', votes: Object.fromEntries(familyOfFive.map((p) => [p.id, 'up'] as const)),
});

const POOL = [falafel, jambalaya, pilaf, soup, ratatouille, chili, eggScramble].map(cand);

/** The week's list is $150 before the drafted dinners; each dinner adds $10 unless `prices` says otherwise. */
function base(over: Partial<PlanBase> & { prices?: Record<string, number> } = {}): PlanBase {
  const { prices = {}, ...rest } = over;
  return {
    days: WEEK,
    open: OPEN,
    fixed: [],
    busy: [],
    pool: POOL,
    people: familyOfFive,
    verdicts: [all('ratatouille'), all('falafel')],
    dinners: [],
    today: TODAY,
    budget: { targetCents: 20000, cushionCents: 2000 },
    cost: (extra) => ({ cents: 15000 + extra.reduce((sum, m) => sum + (prices[m.id] ?? 1000), 0), unpriced: new Set() }),
    ...rest,
  };
}

function entry(slug: string, food: string): FreshEntry {
  const url = `https://example.com/${slug}`;
  const option: RecipeOption = {
    source: 'sites', url, site: 'example.com', title: `New ${slug}`, image: `https://example.com/${slug}.jpg`,
    rating: 4.8, ratingCount: 300, likes: null, totalMinutes: 30, servings: 4,
    ingredients: [`1 lb ${food}`], structured: null, steps: ['Cook it.'],
  };
  const draft: RecipeDraft = {
    name: `New ${slug}`, baseServings: 4,
    ingredients: [{ canonical: food, amount: 1, unit: 'lb', role: 'produce' }],
    vegSwap: null, sourceUrl: url, photo: null, personChanges: [], steps: ['Cook it.'], totalMinutes: 30, method: null,
    makeAhead: false, rating: 4.8, ratingCount: 300, likes: null,
  };
  return { option, draft };
}

const picks = (nights: Night[]): [Day, string][] => nights.map((n) => [n.day, n.kind === 'draft' ? n.mealId : `open:${n.why}`]);
const mealOn = (s: Session, day: Day): string => {
  const n = s.nights.find((x) => x.day === day);
  if (!n || n.kind !== 'draft') throw new Error(`no draft on ${day}`);
  return n.mealId;
};
const newNights = (s: Session): Day[] => s.nights.filter((n) => n.kind === 'draft' && n.isNew).map((n) => n.day);

function run(events: SessionEvent[], from: Session | null = null): Session {
  let s = from;
  for (const e of events) s = step(s, e);
  if (!s) throw new Error('no session');
  return s;
}

const load = (n: 0 | 1 | 2 | 3 = 0, b = base()): Session => run([{ type: 'loaded', base: b, stored: null, newCount: n, now: 0 }]);

describe('loaded', () => {
  it('with no stored draft drafts every open night', () => {
    const s = load();
    expect(s.nights.map((n) => n.day)).toEqual(OPEN);
    expect(s.nights.every((n) => n.kind === 'draft')).toBe(true);
    expect(s.restored).toBe(false);
    expect(s.epoch).toBe(0);
    expect(s.newState).toBe('off');
  });

  it('with a stored draft from today keeps those nights and sets restored', () => {
    const touched = run([{ type: 'tryAnother', base: base(), day: 'tue' }, { type: 'leaveOpen', base: base(), day: 'thu' }], load());
    const stored = toStored(touched, '2026-11-29', TODAY);
    const s = run([{ type: 'loaded', base: base(), stored, newCount: 0, now: 0 }]);
    expect(picks(s.nights)).toEqual(picks(touched.nights));
    expect(s.restored).toBe(true);
    expect(s.touched).toEqual(['tue', 'thu']);
    expect(s.rejected).toEqual(touched.rejected);
    expect(s.leftOpen).toEqual(['thu']);
  });

  it('newState is none until asked, and placed when the restored fresh already fills it', () => {
    expect(load(1).newState).toBe('none');
    const placed = run([
      { type: 'newAsked', epoch: 0, now: 0 },
      { type: 'newArrived', base: base(), epoch: 0, entries: [entry('lentils', 'lentils')], now: 10 },
    ], load(1));
    const s = run([{ type: 'loaded', base: base(), stored: toStored(placed, '2026-11-29', TODAY), newCount: 1, now: 0 }]);
    expect(s.newState).toBe('placed');
    expect(s.fresh).toHaveLength(1);
    expect(newNights(s)).toEqual(newNights(placed));
  });
});

describe('reloaded', () => {
  it('after Wednesday got planned elsewhere drops Wednesday and leaves the others identical', () => {
    const s = load();
    const elsewhere: Meal = { ...falafel, id: 'elsewhere', name: 'Somebody else’s dinner', ingredients: [{ canonical: 'rice', amount: 1, unit: 'cup', role: 'pantry' }] };
    const after = step(s, {
      type: 'reloaded',
      base: base({ open: ['mon', 'tue', 'thu'], fixed: [{ day: 'wed', meal: elsewhere, sourceUrl: null, foods: [] }] }),
    }) as Session;
    expect(picks(after.nights)).toEqual(picks(s.nights).filter(([d]) => d !== 'wed'));
    expect(after.touched).toEqual(s.touched);
    expect(after.epoch).toBe(s.epoch);
  });
});

describe('pricesLanded (P4: one budget pass, untouched nights only)', () => {
  const pricey = (s: Session, day: Day) => base({ prices: { [mealOn(s, day)]: 9000 } });

  it('the first landing past the cushion swaps the priciest untouched night and reports it', () => {
    const s = load();
    const before = mealOn(s, 'tue');
    const after = step(s, { type: 'pricesLanded', base: pricey(s, 'tue') }) as Session;
    expect(after.priced).toBe(true);
    expect(after.budgetPassDone).toBe(true);
    expect(after.budgetSwapped).toEqual(['tue']);
    expect(mealOn(after, 'tue')).not.toBe(before);
    expect(picks(after.nights).filter(([d]) => d !== 'tue')).toEqual(picks(s.nights).filter(([d]) => d !== 'tue'));
  });

  it('after Try another on that night leaves it alone', () => {
    const s = run([{ type: 'tryAnother', base: base(), day: 'tue' }], load());
    const chosen = mealOn(s, 'tue');
    const after = step(s, { type: 'pricesLanded', base: pricey(s, 'tue') }) as Session;
    expect(mealOn(after, 'tue')).toBe(chosen);
    expect(after.budgetSwapped).toEqual([]);
    expect(after.budgetPassDone).toBe(true);
  });

  it('a second landing, still over, swaps nothing more', () => {
    const s = load();
    const first = step(s, { type: 'pricesLanded', base: pricey(s, 'tue') }) as Session;
    const second = step(first, { type: 'pricesLanded', base: pricey(first, 'mon') }) as Session;
    expect(picks(second.nights)).toEqual(picks(first.nights));
    expect(second.budgetSwapped).toEqual(['tue']);
    expect(second.budgetPassDone).toBe(true);
  });

  it('a landing under budget sets nothing', () => {
    const s = load();
    const after = step(s, { type: 'pricesLanded', base: base() }) as Session;
    expect(after.priced).toBe(true);
    expect(after.budgetPassDone).toBe(false);
    expect(after.budgetSwapped).toEqual([]);
    expect(picks(after.nights)).toEqual(picks(s.nights));
  });

  it('re-scores with the new prices: amounts change, picks do not', () => {
    const s = load();
    const after = step(s, { type: 'pricesLanded', base: base({ prices: { [mealOn(s, 'mon')]: 1500 } }) }) as Session;
    expect(picks(after.nights)).toEqual(picks(s.nights));
    const mon = after.nights.find((n) => n.day === 'mon');
    expect(mon?.kind === 'draft' && mon.addsCents).toBe(1500);
  });
});

describe('new recipes', () => {
  it('newAsked finds for the lowest-total non-busy nights, one per wanted recipe, for 12 s', () => {
    const s = run([{ type: 'newAsked', epoch: 0, now: 1000 }], load(3, base({ busy: ['mon'] })));
    expect(s.newState).toBe('finding');
    expect(s.findingUntil).toBe(1000 + FINDING_MS);
    expect(FINDING_MS).toBe(12_000);
    expect([...s.findingDays].sort()).toEqual(['thu', 'tue', 'wed']);
    const two = run([{ type: 'newAsked', epoch: 0, now: 0 }], load(2));
    const lowest = two.nights
      .flatMap((n) => (n.kind === 'draft' ? [{ day: n.day, t: n.points.reduce((a, p) => a + p.points, 0) }] : []))
      .sort((a, b) => a.t - b.t).slice(0, 2).map((x) => x.day);
    expect([...two.findingDays].sort()).toEqual(lowest.sort());
  });

  it('newArrived places them and ends finding', () => {
    const s = run([
      { type: 'newAsked', epoch: 0, now: 0 },
      { type: 'newArrived', base: base(), epoch: 0, entries: [entry('lentils', 'lentils'), entry('tofu', 'tofu')], now: 5 },
    ], load(2));
    expect(s.newState).toBe('placed');
    expect(s.findingDays).toEqual([]);
    expect(newNights(s)).toHaveLength(2);
    expect(s.fresh).toHaveLength(2);
  });

  it('newArrived keeps one entry per recipe page', () => {
    const s = run([
      { type: 'newAsked', epoch: 0, now: 0 },
      { type: 'newArrived', base: base(), epoch: 0, entries: [entry('lentils', 'lentils'), { ...entry('lentils', 'lentils'), option: { ...entry('lentils', 'lentils').option, url: 'https://www.example.com/lentils/' } }], now: 5 },
    ], load(2));
    expect(s.fresh).toHaveLength(1);
  });

  it('newAsked is ignored when the count is 0 or already met', () => {
    const off = load(0);
    expect(step(off, { type: 'newAsked', epoch: 0, now: 0 })).toBe(off);
    const placed = run([
      { type: 'newAsked', epoch: 0, now: 0 },
      { type: 'newArrived', base: base(), epoch: 0, entries: [entry('lentils', 'lentils')], now: 5 },
    ], load(1));
    expect(step(placed, { type: 'newAsked', epoch: 0, now: 9 })).toBe(placed);
  });

  it('newFailed ends finding with none', () => {
    const s = run([{ type: 'newAsked', epoch: 0, now: 0 }, { type: 'newFailed', epoch: 0 }], load(1));
    expect(s.newState).toBe('none');
    expect(s.findingDays).toEqual([]);
  });

  it('P12: Use this week waits while finding', () => {
    const asked = run([{ type: 'newAsked', epoch: 0, now: 0 }], load(1));
    expect(canUse(asked)).toBe(false);
    expect(canUse(run([{ type: 'tick', now: FINDING_MS }], asked))).toBe(true);
  });
});

describe('out of order', () => {
  it('newArrived after a tick past the deadline is dropped', () => {
    const s = run([
      { type: 'newAsked', epoch: 0, now: 1000 },
      { type: 'tick', now: 1000 + FINDING_MS - 1 },
    ], load(1));
    expect(s.newState).toBe('finding');
    const late = run([
      { type: 'tick', now: 1000 + FINDING_MS },
      { type: 'newArrived', base: base(), epoch: 0, entries: [entry('lentils', 'lentils')], now: 1000 + FINDING_MS + 5 },
    ], s);
    expect(late.newState).toBe('none');
    expect(late.findingDays).toEqual([]);
    expect(late.fresh).toEqual([]);
    expect(newNights(late)).toEqual([]);
  });

  it('newArrived from an old epoch after startOver is dropped', () => {
    const s = run([
      { type: 'newAsked', epoch: 0, now: 0 },
      { type: 'startOver', base: base() },
    ], load(1));
    expect(s.epoch).toBe(1);
    const late = step(s, { type: 'newArrived', base: base(), epoch: 0, entries: [entry('lentils', 'lentils')], now: 5 });
    expect(late).toBe(s);
  });

  it('newFailed from an old epoch is dropped', () => {
    const s = run([{ type: 'startOver', base: base() }, { type: 'newAsked', epoch: 1, now: 0 }], load(1));
    expect(step(s, { type: 'newFailed', epoch: 0 })).toBe(s);
  });

  it('pricesLanded (and every other event) before loaded is ignored', () => {
    expect(step(null, { type: 'pricesLanded', base: base() })).toBeNull();
    expect(step(null, { type: 'reloaded', base: base() })).toBeNull();
    expect(step(null, { type: 'tick', now: 1 })).toBeNull();
  });

  it('a second loaded never replaces a draft on screen', () => {
    const s = run([{ type: 'tryAnother', base: base(), day: 'mon' }], load());
    expect(step(s, { type: 'loaded', base: base(), stored: null, newCount: 0, now: 9 })).toBe(s);
  });
});

describe('setCount', () => {
  const twoNew = (): Session => run([
    { type: 'newAsked', epoch: 0, now: 0 },
    { type: 'newArrived', base: base(), epoch: 0, entries: [entry('lentils', 'lentils'), entry('tofu', 'tofu')], now: 5 },
  ], load(2));

  it('2 → 1 keeps one new-recipe night, the earlier one', () => {
    const s = twoNew();
    const [first] = newNights(s);
    const after = step(s, { type: 'setCount', base: base(), n: 1 }) as Session;
    expect(after.newCount).toBe(1);
    expect(newNights(after)).toEqual([first]);
    expect(after.nights.every((n) => n.kind === 'draft')).toBe(true);
    expect(after.fresh).toHaveLength(2);
  });

  it('0 → off and no new-recipe nights', () => {
    const after = step(twoNew(), { type: 'setCount', base: base(), n: 0 }) as Session;
    expect(after.newState).toBe('off');
    expect(newNights(after)).toEqual([]);
  });

  it('raising it keeps fresh and puts a kept one back without asking', () => {
    const one = step(twoNew(), { type: 'setCount', base: base(), n: 1 }) as Session;
    const back = step(one, { type: 'setCount', base: base(), n: 2 }) as Session;
    expect(back.fresh).toHaveLength(2);
    expect(newNights(back)).toHaveLength(2);
    expect(back.newState).toBe('placed');
  });

  it('raising from 0 leaves it to be asked for', () => {
    const s = step(load(0), { type: 'setCount', base: base(), n: 1 }) as Session;
    expect(s.newCount).toBe(1);
    expect(s.newState).toBe('none');
  });
});

describe('the person’s changes', () => {
  it('tryAnother marks the day touched and passes over the old pick', () => {
    const s = load();
    const old = mealOn(s, 'wed');
    const after = step(s, { type: 'tryAnother', base: base(), day: 'wed' }) as Session;
    expect(after.touched).toEqual(['wed']);
    expect(after.rejected.wed).toEqual([old]);
    expect(mealOn(after, 'wed')).not.toBe(old);
  });

  it('leaveOpen marks the day touched and leaves it open', () => {
    const after = step(load(), { type: 'leaveOpen', base: base(), day: 'thu' }) as Session;
    expect(after.touched).toEqual(['thu']);
    expect(after.leftOpen).toEqual(['thu']);
    expect(after.nights.find((n) => n.day === 'thu')).toEqual({ day: 'thu', kind: 'open', why: 'chosen' });
  });

  it('exhausted clears when another night frees a dinner', () => {
    const tight = base({ open: ['mon', 'tue'], pool: [cand(ratatouille), cand(falafel)] });
    const s = load(0, tight);
    const stuck = step(s, { type: 'tryAnother', base: tight, day: 'mon' }) as Session;
    const mon = stuck.nights.find((n) => n.day === 'mon');
    expect(mon?.kind === 'draft' && mon.exhausted).toBe(true);
    const freed = step(stuck, { type: 'leaveOpen', base: tight, day: 'tue' }) as Session;
    const after = freed.nights.find((n) => n.day === 'mon');
    expect(after?.kind === 'draft' && after.exhausted).toBeFalsy();
  });

  it('startOver clears the person’s changes, keeps fresh and savedByUrl, and bumps the epoch', () => {
    const s = run([
      { type: 'tryAnother', base: base(), day: 'mon' },
      { type: 'leaveOpen', base: base(), day: 'tue' },
      { type: 'saved', url: 'https://example.com/x', mealId: 'm1' },
    ], load());
    const fresh = run([{ type: 'startOver', base: base() }], s);
    expect(fresh.epoch).toBe(1);
    expect(fresh.touched).toEqual([]);
    expect(fresh.rejected).toEqual({});
    expect(fresh.leftOpen).toEqual([]);
    expect(fresh.restored).toBe(false);
    expect(fresh.savedByUrl).toEqual({ 'https://example.com/x': 'm1' });
    expect(picks(fresh.nights)).toEqual(picks(load().nights));
  });

  it('saved fills savedByUrl and toStored carries it', () => {
    const s = step(load(), { type: 'saved', url: 'https://example.com/lentils', mealId: 'meal-9' }) as Session;
    expect(s.savedByUrl).toEqual({ 'https://example.com/lentils': 'meal-9' });
    const stored = toStored(s, '2026-11-29', TODAY);
    expect(stored).toMatchObject({ v: 1, weekStart: '2026-11-29', madeOn: TODAY, savedByUrl: { 'https://example.com/lentils': 'meal-9' }, budgetPassDone: false });
    expect(stored.nights).toEqual(s.nights);
  });
});

describe('inputOf', () => {
  it('turns fresh entries into new candidates and carries the session’s own fields', () => {
    const s = run([
      { type: 'leaveOpen', base: base(), day: 'thu' },
      { type: 'newAsked', epoch: 0, now: 0 },
      { type: 'newArrived', base: base(), epoch: 0, entries: [entry('lentils', 'lentils')], now: 5 },
    ], load(1));
    const input = inputOf(base(), s);
    expect(input.fresh.map((c) => [c.meal.id, c.isNew])).toEqual([['new:https://example.com/lentils', true]]);
    expect(input.newCount).toBe(1);
    expect(input.leftOpen).toEqual(['thu']);
    expect(input.pool).toBe(POOL);
  });
});
