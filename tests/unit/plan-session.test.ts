import { describe, expect, it } from 'vitest';
import type { RecipeDraft } from '@/lib/ai/schemas';
import { quickReason } from '@/lib/domain/busy';
import { spreadOut, type Night, type PlanBase, type PlanCandidate } from '@/lib/domain/plan';
import type { Meal } from '@/lib/domain/types';
import type { Verdict } from '@/lib/domain/verdicts';
import type { Day } from '@/lib/domain/weeks';
import { familyOfFive } from '@/lib/fixtures/household';
import { chili, eggScramble, falafel, jambalaya, pilaf, PLAN_FACTS, ratatouille, soup } from '@/lib/fixtures/plan';
import { freshFoods } from '@/lib/plan/inputs';
import type { RecipeOption } from '@/lib/recipes/search/provider';
import type { Taste } from '@/lib/domain/tastes';
import { swapAsk } from '@/lib/plan/flow';
import {
  canUse, FILLING_MS, FINDING_MS, inputOf, nightsToFill, noNewLine, savedInstead, step, toStored, type FreshEntry, type Session, type SessionEvent,
} from '@/lib/plan/session';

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
      { type: 'newAsked', base: base(), epoch: 0, now: 0 },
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
    const s = run([{ type: 'newAsked', base: base({ busy: ['mon'] }), epoch: 0, now: 1000 }], load(3, base({ busy: ['mon'] })));
    expect(s.newState).toBe('finding');
    expect(s.findingUntil).toBe(1000 + FINDING_MS);
    expect(FINDING_MS).toBe(12_000);
    expect([...s.findingDays].sort()).toEqual(['thu', 'tue', 'wed']);
    const two = run([{ type: 'newAsked', base: base(), epoch: 0, now: 0 }], load(2));
    const lowest = two.nights
      .flatMap((n) => (n.kind === 'draft' ? [{ day: n.day, t: n.points.reduce((a, p) => a + p.points, 0) }] : []))
      .sort((a, b) => a.t - b.t).slice(0, 2).map((x) => x.day);
    expect([...two.findingDays].sort()).toEqual(lowest.sort());
  });

  it('newArrived places them and ends finding', () => {
    const s = run([
      { type: 'newAsked', base: base(), epoch: 0, now: 0 },
      { type: 'newArrived', base: base(), epoch: 0, entries: [entry('lentils', 'lentils'), entry('tofu', 'tofu')], now: 5 },
    ], load(2));
    expect(s.newState).toBe('placed');
    expect(s.findingDays).toEqual([]);
    expect(newNights(s)).toHaveLength(2);
    expect(s.fresh).toHaveLength(2);
  });

  it('newArrived keeps one entry per recipe page', () => {
    const s = run([
      { type: 'newAsked', base: base(), epoch: 0, now: 0 },
      { type: 'newArrived', base: base(), epoch: 0, entries: [entry('lentils', 'lentils'), { ...entry('lentils', 'lentils'), option: { ...entry('lentils', 'lentils').option, url: 'https://www.example.com/lentils/' } }], now: 5 },
    ], load(2));
    expect(s.fresh).toHaveLength(1);
  });

  it('newAsked is ignored when the count is 0 or already met', () => {
    const off = load(0);
    expect(step(off, { type: 'newAsked', base: base(), epoch: 0, now: 0 })).toBe(off);
    const placed = run([
      { type: 'newAsked', base: base(), epoch: 0, now: 0 },
      { type: 'newArrived', base: base(), epoch: 0, entries: [entry('lentils', 'lentils')], now: 5 },
    ], load(1));
    expect(step(placed, { type: 'newAsked', base: base(), epoch: 0, now: 9 })).toBe(placed);
  });

  it('newFailed ends finding with none', () => {
    const s = run([{ type: 'newAsked', base: base(), epoch: 0, now: 0 }, { type: 'newFailed', epoch: 0 }], load(1));
    expect(s.newState).toBe('none');
    expect(s.findingDays).toEqual([]);
  });

  it('P12: Use this week waits while finding', () => {
    const asked = run([{ type: 'newAsked', base: base(), epoch: 0, now: 0 }], load(1));
    expect(canUse(asked)).toBe(false);
    expect(canUse(run([{ type: 'tick', now: FINDING_MS }], asked))).toBe(true);
  });
});

describe('out of order', () => {
  it('newArrived after a tick past the deadline is dropped', () => {
    const s = run([
      { type: 'newAsked', base: base(), epoch: 0, now: 1000 },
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
      { type: 'newAsked', base: base(), epoch: 0, now: 0 },
      { type: 'startOver', base: base() },
    ], load(1));
    expect(s.epoch).toBe(1);
    const late = step(s, { type: 'newArrived', base: base(), epoch: 0, entries: [entry('lentils', 'lentils')], now: 5 });
    expect(late).toBe(s);
  });

  it('newFailed from an old epoch is dropped', () => {
    const s = run([{ type: 'startOver', base: base() }, { type: 'newAsked', base: base(), epoch: 1, now: 0 }], load(1));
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
    { type: 'newAsked', base: base(), epoch: 0, now: 0 },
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
      { type: 'newAsked', base: base(), epoch: 0, now: 0 },
      { type: 'newArrived', base: base(), epoch: 0, entries: [entry('lentils', 'lentils')], now: 5 },
    ], load(1));
    const input = inputOf(base(), s);
    expect(input.fresh.map((c) => [c.meal.id, c.isNew])).toEqual([['new:https://example.com/lentils', true]]);
    expect(input.newCount).toBe(1);
    expect(input.leftOpen).toEqual(['thu']);
    expect(input.pool).toBe(POOL);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Fix round 1: out-of-order rows. Each step is an event, or a function of the session so far that gives one.

type Script = (SessionEvent | ((s: Session) => SessionEvent))[];
interface Row { name: string; start: () => Session; script: Script; check: (states: Session[]) => void }

/** Every state, the start included. */
function trace(start: Session, script: Script): Session[] {
  const states = [start];
  for (const ev of script) {
    const cur = states[states.length - 1];
    const next = step(cur, typeof ev === 'function' ? ev(cur) : ev);
    if (!next) throw new Error('no session');
    states.push(next);
  }
  return states;
}

const LENTILS = 'new:https://example.com/lentils';
const lentils = entry('lentils', 'lentils');
const tofu = entry('tofu', 'tofu');
const draftDays = (s: Session): Day[] => s.nights.filter((n) => n.kind === 'draft').map((n) => n.day);
/** Try another on the first draft night that passes `ok` and is not yet touched. */
const tryFirst = (ok: (s: Session, d: Day) => boolean) => (s: Session): SessionEvent => {
  const day = draftDays(s).find((d) => !s.touched.includes(d) && ok(s, d));
  if (!day) throw new Error('no night to try');
  return { type: 'tryAnother', base: base(), day };
};
const last = (states: Session[]): Session => states[states.length - 1];

const rows: Row[] = [
  {
    name: 'I1: Try another on another night while finding; the recipe lands on the placeholder night, not the person’s pick',
    start: () => load(1),
    script: [
      { type: 'newAsked', base: base(), epoch: 0, now: 0 },
      tryFirst((s, d) => !s.findingDays.includes(d)),
      { type: 'newArrived', base: base(), epoch: 0, entries: [lentils], now: 5 },
    ],
    check: ([, asked, tried, end]) => {
      const [x] = tried.touched;
      expect(mealOn(end, x)).toBe(mealOn(tried, x));
      expect(newNights(end)).toEqual(asked.findingDays);
      expect(end.newState).toBe('placed');
    },
  },
  {
    name: 'I1: Try another on the placeholder night moves the placeholder; the recipe never lands on the touched night',
    start: () => load(1),
    script: [
      { type: 'newAsked', base: base(), epoch: 0, now: 0 },
      tryFirst((s, d) => s.findingDays.includes(d)),
      { type: 'newArrived', base: base(), epoch: 0, entries: [lentils], now: 5 },
    ],
    check: ([, asked, tried, end]) => {
      const [x] = tried.touched;
      expect(asked.findingDays).toEqual([x]);
      expect(tried.findingDays).toHaveLength(1);
      expect(tried.findingDays).not.toContain(x);
      expect(mealOn(end, x)).toBe(mealOn(tried, x));
      expect(newNights(end)).toEqual(tried.findingDays);
    },
  },
  {
    name: 'I1: Leave open on the placeholder night moves the placeholder too',
    start: () => load(1),
    script: [
      { type: 'newAsked', base: base(), epoch: 0, now: 0 },
      (s) => ({ type: 'leaveOpen', base: base(), day: s.findingDays[0] }),
    ],
    check: ([, asked, left]) => {
      expect(left.findingDays).toHaveLength(1);
      expect(left.findingDays).not.toContain(asked.findingDays[0]);
      expect(left.newState).toBe('finding');
    },
  },
  {
    name: 'I1: every night touched while finding; the late recipe is dropped quietly and no night changes',
    start: () => load(1),
    script: [
      { type: 'newAsked', base: base(), epoch: 0, now: 0 },
      tryFirst(() => true), tryFirst(() => true), tryFirst(() => true), tryFirst(() => true),
      { type: 'newArrived', base: base(), epoch: 0, entries: [lentils], now: 5 },
    ],
    check: (states) => {
      const before = states[states.length - 2];
      const end = last(states);
      expect(before.findingDays).toEqual([]);
      expect(canUse(before)).toBe(true);
      expect(picks(end.nights)).toEqual(picks(before.nights));
      expect(newNights(end)).toEqual([]);
      expect(end.fresh).toEqual([]);
    },
  },
  {
    name: 'I1: raising the count never puts a found recipe on a touched night',
    start: () => load(2),
    script: [
      { type: 'newAsked', base: base(), epoch: 0, now: 0 },
      { type: 'newArrived', base: base(), epoch: 0, entries: [lentils, tofu], now: 5 },
      { type: 'setCount', base: base(), n: 1 },
      tryFirst((s, d) => !newNights(s).includes(d)),
      tryFirst((s, d) => !newNights(s).includes(d)),
      tryFirst((s, d) => !newNights(s).includes(d)),
      { type: 'setCount', base: base(), n: 2 },
    ],
    check: (states) => {
      const before = states[states.length - 2];
      const end = last(states);
      expect(end.newCount).toBe(2);
      expect(newNights(end)).toEqual(newNights(before));
      expect(picks(end.nights)).toEqual(picks(before.nights));
    },
  },
  {
    name: 'I2: the budget pass swaps out a new recipe; neither a count raise nor a new answer brings it back',
    start: () => load(1),
    script: [
      { type: 'newAsked', base: base(), epoch: 0, now: 0 },
      { type: 'newArrived', base: base(), epoch: 0, entries: [lentils], now: 5 },
      { type: 'pricesLanded', base: base({ prices: { [LENTILS]: 9000 } }) },
      { type: 'setCount', base: base({ prices: { [LENTILS]: 9000 } }), n: 2 },
      { type: 'newAsked', base: base({ prices: { [LENTILS]: 9000 } }), epoch: 0, now: 20_000 },
      { type: 'newArrived', base: base({ prices: { [LENTILS]: 9000 } }), epoch: 0, entries: [lentils], now: 20_005 },
    ],
    check: ([, , placed, priced, raised, , end]) => {
      const [day] = newNights(placed);
      expect(priced.budgetSwapped).toEqual([day]);
      expect(priced.budgetPassDone).toBe(true);
      expect(newNights(priced)).toEqual([]);
      expect(priced.fresh).toEqual([]);
      expect(priced.newState).not.toBe('placed');
      expect(newNights(raised)).toEqual([]);
      expect(end.nights.some((n) => n.kind === 'draft' && n.mealId === LENTILS)).toBe(false);
      expect(end.fresh).toEqual([]);
      expect(end.budgetSwapped).toEqual([day]);
    },
  },
  {
    name: 'I2: the spent recipe stays spent after the draft is stored and loaded again',
    start: () => load(1),
    script: [
      { type: 'newAsked', base: base(), epoch: 0, now: 0 },
      { type: 'newArrived', base: base(), epoch: 0, entries: [lentils], now: 5 },
      { type: 'pricesLanded', base: base({ prices: { [LENTILS]: 9000 } }) },
    ],
    check: (states) => {
      const stored = toStored(last(states), '2026-11-29', TODAY);
      const again = trace(run([{ type: 'loaded', base: base(), stored, newCount: 1, now: 0 }]), [
        { type: 'newAsked', base: base(), epoch: 0, now: 0 },
        { type: 'newArrived', base: base(), epoch: 0, entries: [lentils], now: 5 },
      ]);
      expect(newNights(last(again))).toEqual([]);
      expect(last(again).fresh).toEqual([]);
    },
  },
  {
    name: 'M1: a second newAsked while finding keeps the first 12 s limit',
    start: () => load(1),
    script: [
      { type: 'newAsked', base: base(), epoch: 0, now: 0 },
      { type: 'newAsked', base: base(), epoch: 0, now: 11_000 },
      { type: 'tick', now: FINDING_MS },
    ],
    check: ([, , again, end]) => {
      expect(again.findingUntil).toBe(FINDING_MS);
      expect(end.newState).toBe('none');
    },
  },
  {
    name: 'M8: busy nights come from the base, not from the scorer’s points',
    start: () => load(3),
    script: [{ type: 'newAsked', base: base({ busy: ['mon'] }), epoch: 0, now: 0 }],
    check: ([start, asked]) => {
      const mon = start.nights.find((n) => n.day === 'mon');
      expect(mon?.kind === 'draft' && mon.points.some((p) => p.key === 'quick')).toBe(false);
      expect([...asked.findingDays].sort()).toEqual(['thu', 'tue', 'wed']);
    },
  },
];

describe('fix round 1: out-of-order rows', () => {
  it.each(rows.map((r) => [r.name, r] as const))('%s', (_name, r) => {
    r.check(trace(r.start(), r.script));
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Task 9 folds in R1 and R3 from Task 8's review.

const PRICEY = (): PlanBase => base({ prices: { [LENTILS]: 9000 } });
const holds = (s: Session, id: string): boolean => s.nights.some((n) => n.kind === 'draft' && n.mealId === id);

const task9Rows: Row[] = [
  {
    name: 'R1: Start over, with prices known, trades a new recipe away inside planWeek; it is spent and never comes back',
    start: () => load(1),
    script: [
      { type: 'newAsked', base: base(), epoch: 0, now: 0 },
      { type: 'newArrived', base: base(), epoch: 0, entries: [lentils], now: 5 },
      { type: 'startOver', base: PRICEY() },
      { type: 'newAsked', base: PRICEY(), epoch: 1, now: 70_000 },
      { type: 'newArrived', base: PRICEY(), epoch: 1, entries: [lentils], now: 70_005 },
    ],
    check: ([, , placed, over, , end]) => {
      expect(holds(placed, LENTILS)).toBe(true);
      expect(holds(over, LENTILS)).toBe(false);
      expect(over.fresh).toEqual([]);
      expect(over.spent).toEqual([LENTILS]);
      expect(holds(end, LENTILS)).toBe(false);
      expect(end.fresh).toEqual([]);
    },
  },
  {
    name: 'R1: a stored draft loaded with prices known, whose new recipe planWeek trades away, spends it',
    start: () => {
      const s = run([
        { type: 'newAsked', base: base(), epoch: 0, now: 0 },
        { type: 'newArrived', base: base(), epoch: 0, entries: [lentils], now: 5 },
      ], load(1));
      const stored = { ...toStored(s, '2026-11-29', TODAY), nights: [] };
      return run([{ type: 'loaded', base: PRICEY(), stored, newCount: 1, now: 0 }]);
    },
    script: [],
    check: ([s]) => {
      expect(holds(s, LENTILS)).toBe(false);
      expect(s.fresh).toEqual([]);
      expect(s.spent).toEqual([LENTILS]);
    },
  },
  {
    name: 'R1: reloaded, with prices known, places a new recipe on a night it re-picks and trades it; it is spent',
    start: () => load(1),
    script: [
      { type: 'newAsked', base: base(), epoch: 0, now: 0 },
      { type: 'newArrived', base: base(), epoch: 0, entries: [lentils], now: 5 },
      // The other phone plans that night, then takes it off again.
      (s) => ({ type: 'reloaded', base: { ...PRICEY(), open: OPEN.filter((d) => !newNights(s).includes(d)) } }),
      { type: 'reloaded', base: PRICEY() },
    ],
    check: ([, , placed, , end]) => {
      expect(holds(placed, LENTILS)).toBe(true);
      expect(holds(end, LENTILS)).toBe(false);
      expect(end.spent).toEqual([LENTILS]);
      expect(end.fresh).toEqual([]);
    },
  },
  {
    name: 'R3: a second newAsked while finding, with nothing changed, returns the same session object',
    start: () => load(1),
    script: [
      { type: 'newAsked', base: base(), epoch: 0, now: 0 },
      { type: 'newAsked', base: base(), epoch: 0, now: 3_000 },
    ],
    check: ([, asked, again]) => {
      expect(asked.newState).toBe('finding');
      expect(again).toBe(asked);
    },
  },
];

describe('Task 9: R1 and R3', () => {
  it.each(task9Rows.map((r) => [r.name, r] as const))('%s', (_name, r) => {
    r.check(trace(r.start(), r.script));
  });
});


const task10Rows: Row[] = [
  {
    name: 'I2: a search that comes back empty says "No new recipe this time"',
    start: () => load(1),
    script: [
      { type: 'newAsked', base: base(), epoch: 0, now: 0 },
      { type: 'newFailed', epoch: 0 },
    ],
    check: ([, , end]) => {
      expect(end.noneWhy).toBe('searched');
      expect(noNewLine(end)).toBe(true);
    },
  },
  {
    name: 'I2: never asked yet: no line',
    start: () => load(1),
    script: [],
    check: ([s]) => {
      expect(s.noneWhy).toBeNull();
      expect(noNewLine(s)).toBe(false);
    },
  },
  {
    name: 'I2: straight after the budget pass trades the new recipe away: traded, no line',
    start: () => load(1),
    script: [
      { type: 'newAsked', base: base(), epoch: 0, now: 0 },
      { type: 'newArrived', base: base(), epoch: 0, entries: [lentils], now: 5 },
      { type: 'pricesLanded', base: PRICEY() },
    ],
    check: (states) => {
      const end = last(states);
      expect(end.newState).toBe('none');
      expect(end.noneWhy).toBe('traded');
      expect(noNewLine(end)).toBe(false);
    },
  },
  {
    name: 'I2: a raise after the swap that finds nothing says it',
    start: () => load(1),
    script: [
      { type: 'newAsked', base: base(), epoch: 0, now: 0 },
      { type: 'newArrived', base: base(), epoch: 0, entries: [lentils], now: 5 },
      { type: 'pricesLanded', base: PRICEY() },
      { type: 'setCount', base: PRICEY(), n: 2 },
      { type: 'newAsked', base: PRICEY(), epoch: 0, now: 20_000 },
      { type: 'newFailed', epoch: 0 },
    ],
    check: (states) => {
      const end = last(states);
      expect(states[5].newState).toBe('finding');
      expect(end.newState).toBe('none');
      expect(end.noneWhy).toBe('searched');
      expect(noNewLine(end)).toBe(true);
    },
  },
  {
    name: 'I2: a raise after the swap that times out says it too',
    start: () => load(1),
    script: [
      { type: 'newAsked', base: base(), epoch: 0, now: 0 },
      { type: 'newArrived', base: base(), epoch: 0, entries: [lentils], now: 5 },
      { type: 'pricesLanded', base: PRICEY() },
      { type: 'setCount', base: PRICEY(), n: 2 },
      { type: 'newAsked', base: PRICEY(), epoch: 0, now: 20_000 },
      { type: 'tick', now: 20_000 + FINDING_MS },
    ],
    check: (states) => expect(noNewLine(last(states))).toBe(true),
  },
  {
    name: 'I2: Start over after the swap resets the reason: no "No new recipe" line',
    start: () => load(1),
    script: [
      { type: 'newAsked', base: base(), epoch: 0, now: 0 },
      { type: 'newArrived', base: base(), epoch: 0, entries: [lentils], now: 5 },
      { type: 'pricesLanded', base: PRICEY() },
      { type: 'startOver', base: PRICEY() },
    ],
    check: (states) => {
      const end = last(states);
      expect(end.spent).toEqual([LENTILS]);
      expect(end.budgetSwapped).toEqual([]);
      expect(end.newState).toBe('none');
      expect(end.noneWhy).not.toBe('searched');
      expect(noNewLine(end)).toBe(false);
    },
  },
  {
    name: 'I2: a search that ends empty, then Start over: the reason is reset',
    start: () => load(1),
    script: [
      { type: 'newAsked', base: base(), epoch: 0, now: 0 },
      { type: 'newFailed', epoch: 0 },
      { type: 'startOver', base: base() },
    ],
    check: (states) => {
      expect(last(states).noneWhy).toBeNull();
      expect(noNewLine(last(states))).toBe(false);
    },
  },
  {
    name: 'settledState: one of two new recipes on the draft is placed, never none, and no "all from your own list"',
    start: () => load(2),
    script: [
      { type: 'newAsked', base: base(), epoch: 0, now: 0 },
      { type: 'newArrived', base: base(), epoch: 0, entries: [lentils], now: 5 },
      { type: 'setCount', base: base(), n: 1 },
      { type: 'setCount', base: base(), n: 2 },
    ],
    check: ([, , placed, , raised]) => {
      expect(newNights(placed)).toHaveLength(1);
      expect(placed.newState).toBe('placed');
      expect(newNights(raised)).toHaveLength(1);
      expect(raised.newState).toBe('placed');
      expect(noNewLine(raised)).toBe(false);
    },
  },
  {
    name: 'settledState: a second search for the other one that finds nothing keeps the placed one, and no line',
    start: () => load(2),
    script: [
      { type: 'newAsked', base: base(), epoch: 0, now: 0 },
      { type: 'newArrived', base: base(), epoch: 0, entries: [lentils], now: 5 },
      { type: 'newAsked', base: base(), epoch: 0, now: 70_000 },
      { type: 'newFailed', epoch: 0 },
    ],
    check: (states) => {
      const end = last(states);
      expect(newNights(end)).toHaveLength(1);
      expect(end.newState).toBe('placed');
      expect(noNewLine(end)).toBe(false);
    },
  },
];

describe('Task 10: why there is no new recipe', () => {
  it.each(task10Rows.map((r) => [r.name, r] as const))('%s', (_name, r) => {
    r.check(trace(r.start(), r.script));
  });
});

describe('nights with no dinner of their own to take', () => {
  const FOODS = ['lentils', 'leeks', 'beets', 'okra', 'fennel'];
  const entries = FOODS.map((f) => entry(f, f));
  const find = (s: Session, b: PlanBase): Session => run([{ type: 'newAsked', base: b, epoch: 0, now: 0 }], s);
  const land = (s: Session, b: PlanBase, list: FreshEntry[], more = true): Session =>
    run([{ type: 'newArrived', base: b, epoch: 0, entries: list, now: 1, more }], s);

  it('an empty pool: every open night looks for a recipe, and each lands as it is read', () => {
    const b = base({ pool: [] });
    let s = find(load(1, b), b);
    expect(s.findingDays).toEqual(OPEN);
    expect(s.findingUntil).toBe(FILLING_MS);
    s = land(s, b, [entries[0]]);
    expect(newNights(s)).toHaveLength(1);
    expect(s.newState).toBe('finding');
    expect(s.findingDays).toHaveLength(OPEN.length - 1);
    for (const e of entries.slice(1, OPEN.length)) s = land(s, b, [e]);
    expect(newNights(s)).toEqual(OPEN);
    expect(s.newState).toBe('placed');
    expect(nightsToFill(s)).toEqual([]);
  });

  it('a few of their own: those stay, and the rest of the week is filled past the count', () => {
    const b = base({ pool: [cand(ratatouille), cand(falafel)] });
    const before = load(1, b);
    const own = picks(before.nights).filter(([, id]) => !id.startsWith('open:'));
    expect(own).toHaveLength(2);
    let s = find(before, b);
    expect(s.findingDays).toHaveLength(OPEN.length - 2);
    for (const e of entries) s = land(s, b, [e]);
    expect(nightsToFill(s)).toEqual([]);
    expect(picks(s.nights)).toEqual(expect.arrayContaining(own));
    // Reopened later: the same week, though it holds more new recipes than the count.
    const again = run([{ type: 'loaded', base: b, stored: toStored(s, '2026-11-29', TODAY), newCount: 1, now: 0 }]);
    expect(picks(again.nights)).toEqual(picks(s.nights));
  });

  it('a quick night takes only a quick recipe, and a night turned off is never filled', () => {
    const b = base({ pool: [], busy: [OPEN[1]] });
    const off = OPEN[0];
    const slow = { ...entries[0], draft: { ...entries[0].draft, totalMinutes: 90 }, option: { ...entries[0].option, totalMinutes: 90 } };
    let s = run([{ type: 'loaded', base: b, stored: null, newCount: 1, now: 0, off: [off] }]);
    s = find(s, b);
    expect(s.findingDays).not.toContain(off);
    s = land(s, b, [entries[1], slow]);
    expect(mealOn(s, OPEN[1])).toBe('new:https://example.com/leeks');
    expect(s.nights.find((n) => n.day === off)).toEqual({ day: off, kind: 'open', why: 'chosen' });
  });

  it('time runs out: what landed stays, and the nights left say so', () => {
    const b = base({ pool: [] });
    let s = land(find(load(1, b), b), b, [entries[0]]);
    s = run([{ type: 'tick', now: FILLING_MS }], s);
    expect(newNights(s)).toHaveLength(1);
    expect(nightsToFill(s)).toHaveLength(OPEN.length - 1);
    expect(s.newState).toBe('placed');
  });

  it('None leaves them open', () => {
    const b = base({ pool: [] });
    expect(nightsToFill(load(0, b))).toEqual([]);
    expect(find(load(0, b), b).newState).toBe('off');
  });
});

describe('a new recipe every night', () => {
  const seven = (n: number, tastes: Taste[] = ['italian', 'mexican'], from = 0): FreshEntry[] =>
    Array.from({ length: n }, (_, i) => {
      const e = entry(`dish-${from + i}`, ['kale', 'squash', 'beets', 'corn', 'leeks', 'okra', 'peas', 'fennel', 'radish'][(from + i) % 9]);
      return { ...e, option: { ...e.option, taste: tastes[(from + i) % tastes.length] } };
    });
  const start = (b: PlanBase): Session => {
    const s = step(null, { type: 'loaded', base: b, stored: null, newCount: 7, now: 0 })!;
    return step(s, { type: 'newAsked', base: b, epoch: s.epoch, now: 0 })!;
  };
  const tasteOn = (s: Session, day: Day) => s.fresh.find((f) => mealOn(s, day) === `new:${f.option.url}`)?.option.taste;

  it('every night looks for one, the busy ones too, with the saved picks beneath', () => {
    const b = base({ busy: ['tue'] });
    const s = start(b);
    expect(s.findingDays.slice().sort()).toEqual(['mon', 'thu', 'tue', 'wed']);
    expect(s.findingUntil).toBe(FILLING_MS);
    expect(s.nights.every((n) => n.kind === 'draft' && !n.isNew)).toBe(true);
  });

  it('they land as they come, and no cuisine is had two nights running', () => {
    const b = base();
    let s = start(b);
    for (const e of seven(4)) s = step(s, { type: 'newArrived', base: b, epoch: s.epoch, entries: [e], now: 1, more: true })!;
    expect(s.newState).toBe('placed');
    const got = OPEN.map((d) => tasteOn(s, d));
    expect(got.filter((t) => t === 'italian')).toHaveLength(2);
    for (let i = 1; i < got.length; i++) expect(got[i]).not.toBe(got[i - 1]);
  });

  it('the one to spare, after every night has its own, is kept for a Swap and moves nothing', () => {
    const b = base();
    let s = start(b);
    const all = seven(5);
    for (const e of all.slice(0, 4)) s = step(s, { type: 'newArrived', base: b, epoch: s.epoch, entries: [e], now: 1, more: true })!;
    const after = step(s, { type: 'newArrived', base: b, epoch: s.epoch, entries: [all[4]], now: 1, more: true })!;
    expect(after.nights).toEqual(s.nights);
    expect(after.newState).toBe('placed');
    expect(after.fresh).toHaveLength(5);
    const swapped = step(after, { type: 'tryAnother', base: b, day: 'mon', now: 1 })!;
    expect(mealOn(swapped, 'mon')).toBe(`new:${all[4].option.url}`);
    // Time ran out with nights still without one: a late answer changes nothing.
    let late = start(b);
    late = step(late, { type: 'newArrived', base: b, epoch: late.epoch, entries: [all[0]], now: 1, more: true })!;
    late = step(late, { type: 'tick', now: FILLING_MS })!;
    expect(step(late, { type: 'newArrived', base: b, epoch: late.epoch, entries: [all[1]], now: 1, more: true })).toBe(late);
  });

  it('whatever order they come in, they make room for each other', () => {
    const b = base({ open: WEEK, busy: ['wed'] });
    const kinds: Taste[] = ['thai', 'mexican', 'thai', 'indian', 'italian', 'italian', 'indian'];
    for (const turn of [0, 1, 2, 3, 4, 5, 6]) {
      let s = start(b);
      const all = seven(7, kinds);
      for (const e of [...all.slice(turn), ...all.slice(0, turn)].reverse()) {
        s = step(s, { type: 'newArrived', base: b, epoch: s.epoch, entries: [e], now: 1, more: true })!;
      }
      const got = WEEK.map((d) => tasteOn(s, d));
      expect(got.slice().sort()).toEqual(kinds.slice().sort());
      for (let i = 1; i < 7; i++) expect(got[i], got.join()).not.toBe(got[i - 1]);
    }
  });

  it('one kind of cooking all week stays as it landed, and a night the person changed is never moved', () => {
    const b = base();
    let s = start(b);
    s = step(s, { type: 'newArrived', base: b, epoch: s.epoch, entries: seven(4, ['thai']), now: 1 })!;
    expect(spreadOut(inputOf(b, s), s.nights)).toBe(s.nights);
    const two = step(start(b), { type: 'newArrived', base: b, epoch: 0, entries: seven(4), now: 1 })!;
    const swapped = two.nights.map((n, i, all) => ({ ...(all[[0, 2, 1, 3][i]]), day: n.day })) as Night[];
    expect(spreadOut(inputOf(b, two), swapped, OPEN)).toBe(swapped);
    const fixed = spreadOut(inputOf(b, two), swapped).map((n) => n.kind === 'draft' && two.fresh.find((f) => `new:${f.option.url}` === n.mealId)?.option.taste);
    expect(fixed[0]).not.toBe(fixed[1]);
    expect(fixed[1]).not.toBe(fixed[2]);
  });

  it('a search that comes up short leaves the saved picks, says which, and can look again', () => {
    const b = base();
    let s = start(b);
    s = step(s, { type: 'newArrived', base: b, epoch: s.epoch, entries: seven(2), now: 1, more: true })!;
    s = step(s, { type: 'newFailed', epoch: s.epoch })!;
    expect(s.newState).toBe('placed');
    expect(savedInstead(s)).toHaveLength(2);
    const again = step(s, { type: 'newAsked', base: b, epoch: s.epoch, now: 5 })!;
    expect(again.findingDays.slice().sort()).toEqual(savedInstead(s).sort());
  });

  it('Swap takes the spare, then looks for another while the dinner stands, and only new ones are offered', () => {
    const b = base();
    let s = start(b);
    s = step(s, { type: 'newArrived', base: b, epoch: s.epoch, entries: seven(5), now: 1 })!;
    const first = mealOn(s, 'tue');
    s = step(s, { type: 'tryAnother', base: b, day: 'tue', now: 100 })!;
    const spare = mealOn(s, 'tue');
    expect(spare).not.toBe(first);
    expect(spare).toMatch(/^new:/);
    expect(s.newState).toBe('placed');

    const waiting = step(s, { type: 'tryAnother', base: b, day: 'tue', now: 200 })!;
    expect(waiting.swapping).toEqual(['tue']);
    expect(waiting.findingDays).toEqual(['tue']);
    expect(waiting.findingUntil).toBe(200 + FILLING_MS);
    expect(canUse(waiting)).toBe(false);
    expect(mealOn(waiting, 'tue')).toBe(spare);

    const landed = step(waiting, { type: 'swapArrived', base: b, epoch: s.epoch, day: 'tue', entries: seven(1, ['thai'], 6) })!;
    expect(mealOn(landed, 'tue')).toBe('new:https://example.com/dish-6');
    expect(landed.newState).toBe('placed');
    expect(landed.swapping).toEqual([]);

    for (const none of [
      step(waiting, { type: 'swapArrived', base: b, epoch: s.epoch, day: 'tue', entries: [] })!,
      step(waiting, { type: 'tick', now: 200 + FILLING_MS })!,
    ]) {
      expect(mealOn(none, 'tue')).toBe(spare);
      expect(none.nights.find((n) => n.day === 'tue')).toMatchObject({ exhausted: true });
      expect(none.newState).toBe('placed');
    }
  });

  it('offline there is nothing to look for: that is everything that fits', () => {
    const b = base();
    let s = start(b);
    s = step(s, { type: 'newArrived', base: b, epoch: s.epoch, entries: seven(4), now: 1 })!;
    s = step(s, { type: 'tryAnother', base: b, day: 'tue' })!;
    expect(s.swapping).toEqual([]);
    expect(s.nights.find((n) => n.day === 'tue')).toMatchObject({ exhausted: true });
  });

  it('a Swap goes on waiting when the week\u2019s own search ends', () => {
    const b = base();
    let s = start(b);
    s = step(s, { type: 'newArrived', base: b, epoch: s.epoch, entries: seven(2), now: 1, more: true })!;
    const day = OPEN.find((d) => !s.findingDays.includes(d))!;
    s = step(s, { type: 'tryAnother', base: b, day, now: 10 })!;
    expect(s.swapping).toEqual([day]);
    s = step(s, { type: 'newFailed', epoch: s.epoch })!;
    expect(s.newState).toBe('finding');
    expect(s.findingDays).toEqual([day]);
  });

  it('money waits for the new recipes, then trades only between them', () => {
    const b = base({ prices: { 'new:https://example.com/dish-0': 9000, 'new:https://example.com/dish-4': 500 } });
    let s = start(b);
    s = step(s, { type: 'pricesLanded', base: base({ prices: { ratatouille: 20000, falafel: 20000 } }) })!;
    expect(s.budgetPassDone).toBe(false);
    s = step(s, { type: 'newArrived', base: b, epoch: s.epoch, entries: seven(5), now: 1 })!;
    s = step(s, { type: 'pricesLanded', base: b })!;
    expect(s.nights.every((n) => n.kind === 'draft' && n.isNew)).toBe(true);
    expect(Object.values(picks(s.nights)).map(([, id]) => id)).not.toContain('new:https://example.com/dish-0');
  });

  it('swapAsk: a cuisine neither neighbor has, the night\u2019s own first, then the next', () => {
    const b = base();
    let s = start(b);
    s = step(s, { type: 'newArrived', base: b, epoch: s.epoch, entries: seven(4), now: 1 })!;
    expect(swapAsk(s, ['italian', 'mexican'], WEEK)).toBeNull();
    const own = tasteOn(s, 'tue')!;
    const beside = tasteOn(s, 'mon')!;
    const w = step(s, { type: 'tryAnother', base: b, day: 'tue', now: 1 })!;
    expect(swapAsk(w, ['italian', 'mexican', 'thai'], WEEK)).toEqual({ day: 'tue', tastes: [own] });
    expect(swapAsk({ ...w, rejected: { tue: ['a', 'b'] } }, ['italian', 'mexican', 'thai'], WEEK)!.tastes).not.toContain(beside);
    expect(swapAsk(w, [], WEEK)).toEqual({ day: 'tue', tastes: [] });
  });
});
