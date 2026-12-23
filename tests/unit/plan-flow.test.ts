import { describe, expect, it } from 'vitest';
import type { RecipeDraft } from '@/lib/ai/schemas';
import type { PlanBase, PlanCandidate } from '@/lib/domain/plan';
import type { Meal } from '@/lib/domain/types';
import type { Verdict } from '@/lib/domain/verdicts';
import type { Day } from '@/lib/domain/weeks';
import { familyOfFive } from '@/lib/fixtures/household';
import { chili, eggScramble, falafel, jambalaya, pilaf, ratatouille, soup } from '@/lib/fixtures/plan';
import type { MatchRow } from '@/lib/list/matches';
import {
  ASK_GAP_MS, decideAsk, excludeKeys, freshLeads, matchKey, plannable, screenState, stillWanted, stopsDrafting, topCuisines,
  withMatches,
} from '@/lib/plan/flow';
import { freshFoods } from '@/lib/plan/inputs';
import { step, type FreshEntry, type Session, type SessionEvent } from '@/lib/plan/session';
import type { RecipeOption } from '@/lib/recipes/search/provider';
import type { ListInputs } from '@/lib/useWeekList';

const WEEK: Day[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const cand = (meal: Meal): PlanCandidate => ({
  meal, sourceUrl: null, regular: false, quick: null, minutes: null, foods: freshFoods(meal), isNew: false, loved: 0,
});
const all = (mealId: string): Verdict => ({
  mealId, eatenOn: '2026-10-01', status: 'answered', votes: Object.fromEntries(familyOfFive.map((p) => [p.id, 'up'] as const)),
});
const POOL = [falafel, jambalaya, pilaf, soup, ratatouille, chili, eggScramble].map(cand);

function base(prices: Record<string, number> = {}): PlanBase {
  return {
    days: WEEK, open: ['mon', 'tue', 'wed', 'thu'], fixed: [], busy: [], pool: POOL, people: familyOfFive,
    verdicts: [all('ratatouille'), all('falafel')], dinners: [], today: '2026-11-29',
    budget: { targetCents: 20000, cushionCents: 2000 },
    cost: (extra) => ({ cents: 15000 + extra.reduce((sum, m) => sum + (prices[m.id] ?? 1000), 0), unpriced: new Set() }),
  };
}

function option(slug: string): RecipeOption {
  return {
    source: 'sites', url: `https://www.example.com/${slug}/`, site: 'example.com', title: `New ${slug}`, image: '',
    rating: null, ratingCount: null, likes: null, totalMinutes: 30, servings: 4, ingredients: ['1 lb lentils'], structured: null, steps: [],
  };
}
function entry(slug: string): FreshEntry {
  const draft: RecipeDraft = {
    name: `New ${slug}`, baseServings: 4, ingredients: [{ canonical: 'lentils', amount: 1, unit: 'lb', role: 'produce' }],
    vegSwap: null, sourceUrl: null, photo: null, personChanges: [], steps: null, totalMinutes: 30, method: null,
    makeAhead: false, rating: null, ratingCount: null, likes: null,
  };
  return { option: option(slug), draft };
}

function run(events: SessionEvent[]): Session {
  let s: Session | null = null;
  for (const e of events) s = step(s, e);
  if (!s) throw new Error('no session');
  return s;
}
const load = (n: 0 | 1 | 2 | 3) => run([{ type: 'loaded', base: base(), stored: null, newCount: n, now: 0 }]);

const ask = (session: Session | null, over: Partial<Parameters<typeof decideAsk>[0]> = {}) =>
  decideAsk({
    session, base: base(), offline: false, asking: false, personAsked: false, autoAsk: true,
    lastAsk: -Infinity, now: 100_000, ...over,
  });

describe('small helpers', () => {
  it('withMatches keeps the newer search per store and food', () => {
    const row = (canonical: string, fetchedAt: string): MatchRow =>
      ({ canonical, locationId: 'L1', term: canonical, candidates: [], fetchedAt }) as MatchRow;
    const raw = { matches: [row('onion', '2026-11-01'), row('rice', '2026-11-20')] } as ListInputs;
    const fetched = new Map([row('onion', '2026-11-28'), row('rice', '2026-11-10'), row('leek', '2026-11-28')].map((m) => [matchKey(m), m]));
    const got = withMatches(raw, fetched).matches ?? [];
    expect(Object.fromEntries(got.map((m) => [m.canonical, m.fetchedAt]))).toEqual({
      onion: '2026-11-28', rice: '2026-11-20', leek: '2026-11-28',
    });
    expect(withMatches(raw, new Map())).toBe(raw);
  });

  it('plannable: a favorite, or a meal most of the family liked', () => {
    expect(plannable([{ id: 'a', is_favorite: true }], [])).toBe(true);
    expect(plannable([{ id: 'ratatouille', is_favorite: false }], [all('ratatouille')])).toBe(true);
    expect(plannable([{ id: 'b', is_favorite: false }], [])).toBe(false);
    expect(plannable([], [])).toBe(false);
  });

  it('topCuisines: at most three, most first', () => {
    expect(topCuisines(POOL).length).toBeLessThanOrEqual(3);
    expect(topCuisines([])).toEqual([]);
  });

  it('stopsDrafting on the cap and the limits, not on a page that would not read', () => {
    expect(['cap', 'slow', 'busy', 'source_limit', 'unauthorized'].every(stopsDrafting)).toBe(true);
    expect(stopsDrafting('unreadable')).toBe(false);
    expect(stopsDrafting('other')).toBe(false);
  });
});

describe('decideAsk', () => {
  it('asks on its own once on load, one recipe per Finding night', () => {
    const d = ask(load(2));
    expect(d.kind).toBe('ask');
    if (d.kind === 'ask') expect(d.want).toBe(2);
  });

  it('nothing of their own: one recipe for every open night, and how many must be quick', () => {
    const bare: PlanBase = { ...base(), pool: [], busy: ['tue'] };
    const s = run([{ type: 'loaded', base: bare, stored: null, newCount: 1, now: 0 }]);
    expect(ask(s, { base: bare })).toMatchObject({ kind: 'ask', want: 4, quick: 1 });
    // Some already found: the nights still open are asked for all the same.
    expect(ask({ ...s, fresh: [entry('a')] }, { base: bare })).toMatchObject({ kind: 'ask', want: 4 });
  });

  it('None never asks, even with nights left open', () => {
    const bare: PlanBase = { ...base(), pool: [] };
    const s = run([{ type: 'loaded', base: bare, stored: null, newCount: 0, now: 0 }]);
    expect(ask(s, { base: bare })).toEqual({ kind: 'skip', settled: true });
  });

  it('never on its own while a recipe is spent', () => {
    expect(ask({ ...load(1), spent: ['new:https://example.com/x'] })).toEqual({ kind: 'skip', settled: false });
  });

  it('a raise of the count asks even with a recipe spent', () => {
    expect(ask({ ...load(1), spent: ['new:https://example.com/x'] }, { personAsked: true, autoAsk: false }).kind).toBe('ask');
  });

  it('waits out the minute since the last ask, keeping the raise', () => {
    expect(ask(load(1), { lastAsk: 100_000 - 1_000 })).toEqual({ kind: 'wait', ms: ASK_GAP_MS - 1_000 });
  });

  it('I1: a raise that wants nothing (the found recipe went back) is settled, so it cannot ask later', () => {
    const s = { ...load(1), fresh: [entry('a')] };
    expect(ask(s, { personAsked: true, autoAsk: false })).toEqual({ kind: 'skip', settled: true });
  });

  it('I1: a raise with no night to show "Finding…" on is settled', () => {
    const s = load(1);
    const allTouched = { ...s, touched: s.nights.map((n) => n.day) };
    expect(ask(allTouched, { personAsked: true, autoAsk: false })).toEqual({ kind: 'skip', settled: true });
  });

  it('I1: a raise made offline is settled; one made while a request is out waits for it', () => {
    expect(ask(load(1), { personAsked: true, offline: true })).toEqual({ kind: 'skip', settled: true });
    expect(ask(load(1), { personAsked: true, asking: true })).toEqual({ kind: 'skip', settled: false });
  });

  it('M3: a raise that wants nothing is settled even while a request is out', () => {
    const s = { ...load(1), fresh: [entry('a')] };
    expect(ask(s, { personAsked: true, autoAsk: false, asking: true })).toEqual({ kind: 'skip', settled: true });
  });
});

describe('screenState (I2: error only with no draft on screen)', () => {
  const st = (o: Partial<Parameters<typeof screenState>[0]>) =>
    screenState({ hasSession: false, hasData: true, weekError: false, offline: false, inputsFailed: false, timedOut: false, ...o });

  it('a draft on screen stays, whatever fails', () => {
    expect(st({ hasSession: true, weekError: true, inputsFailed: true, timedOut: true, offline: true })).toBe('ready');
  });
  it('no week data: error, or the offline sentence', () => {
    expect(st({ hasData: false, weekError: true })).toBe('error');
    expect(st({ hasData: false, offline: true })).toBe('offline');
    expect(st({ hasData: false })).toBe('loading');
  });
  it('week data but the pool or the list inputs failed: error, not a skeleton for ever', () => {
    expect(st({ inputsFailed: true })).toBe('error');
    expect(st({ inputsFailed: true, offline: true })).toBe('offline');
  });
  it('after 10 s with no draft: error', () => {
    expect(st({ timedOut: true })).toBe('error');
    expect(st({})).toBe('loading');
  });
});

describe('I3: which leads to draft, and when to stop', () => {
  it('never drafts a recipe already found or spent in this draft', () => {
    const s = { ...load(1), fresh: [entry('held')], spent: ['new:https://example.com/spent'] };
    const leads = [option('held'), option('spent'), option('new')];
    expect(freshLeads(leads, s).map((o) => o.title)).toEqual(['New new']);
  });

  it('excludeKeys: the found and spent recipes as link keys, at most 50', () => {
    const s = { ...load(1), fresh: [entry('held')], spent: ['new:https://example.com/spent'] };
    expect(excludeKeys(s)).toEqual(['https://example.com/spent', 'https://example.com/held']);
    const many = { ...s, spent: Array.from({ length: 60 }, (_, i) => `new:https://example.com/${i}`) };
    expect(excludeKeys(many)).toHaveLength(50);
  });

  it('M4: excludeKeys keeps the spent keys when it has to cut', () => {
    const many = { ...load(1), fresh: [entry('held')], spent: Array.from({ length: 60 }, (_, i) => `new:https://example.com/${i}`) };
    expect(excludeKeys(many)).toEqual(Array.from({ length: 50 }, (_, i) => `https://example.com/${i}`));
  });

  it('stillWanted only while finding in the same epoch', () => {
    const s = load(1);
    const finding: Session = { ...s, newState: 'finding' };
    expect(stillWanted(finding, 0)).toBe(true);
    expect(stillWanted({ ...finding, epoch: 1 }, 0)).toBe(false);
    expect(stillWanted({ ...finding, newState: 'none' }, 0)).toBe(false);
    expect(stillWanted(null, 0)).toBe(false);
  });
});
