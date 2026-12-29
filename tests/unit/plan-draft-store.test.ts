import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearStored, draftKey, likesKey, loadStored, NEW_COUNT_KEY, readLikes, readNewCount, saveStored, writeLikes, writeNewCount, type StoredDraft,
} from '@/lib/plan/draft-store';

function fakeStorage(initial: Record<string, string> = {}): Storage & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    get length() { return data.size; },
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
  };
}

const TODAY = '2026-11-30';
const WEEK = '2026-11-29';
const KEY = 'plan:h1:2026-11-29';

const good = (): StoredDraft => ({
  v: 1,
  weekStart: WEEK,
  madeOn: TODAY,
  newCount: 1,
  nights: [
    { day: 'mon', kind: 'draft', mealId: 'falafel', isNew: false, addsCents: 1000, points: [{ key: 'all_liked', points: 30 }, { key: 'rested', points: 4, lastHad: null }] },
    { day: 'tue', kind: 'draft', mealId: 'new:https://example.com/lentils', isNew: true, addsCents: null, points: [{ key: 'new', points: 20 }], exhausted: true },
    { day: 'wed', kind: 'open', why: 'chosen' },
  ],
  rejected: { mon: ['soup'] },
  leftOpen: ['wed'],
  touched: ['mon', 'wed'],
  fresh: [{
    option: {
      source: 'sites', url: 'https://example.com/lentils', site: 'example.com', title: 'Lentil soup', image: 'https://example.com/l.jpg',
      rating: 4.7, ratingCount: 120, likes: null, totalMinutes: 30, servings: 4, ingredients: ['1 cup lentils'], structured: null,
      steps: ['Simmer the lentils.'],
    },
    draft: {
      name: 'Lentil soup', baseServings: 4, ingredients: [{ canonical: 'lentils', amount: 1, unit: 'cup', role: 'veg_protein' }],
      vegSwap: null, sourceUrl: 'https://example.com/lentils', photo: null, personChanges: [], steps: ['Simmer the lentils.'],
      totalMinutes: 30, method: null, makeAhead: false, rating: 4.7, ratingCount: 120, likes: null,
    },
  }],
  savedByUrl: { 'https://example.com/lentils': 'meal-1' },
  budgetPassDone: true,
  spent: ['new:https://example.com/pricey'],
});

describe('draft-store', () => {
  let s: ReturnType<typeof fakeStorage>;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-30T18:00:00Z'));
    s = fakeStorage();
    vi.stubGlobal('localStorage', s);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('draftKey is plan:<household>:<week start>', () => {
    expect(draftKey('h1', WEEK)).toBe(KEY);
  });

  it('a good draft round-trips', () => {
    saveStored('h1', good());
    expect(s.data.has(KEY)).toBe(true);
    expect(loadStored('h1', WEEK, TODAY)).toEqual(good());
    expect(loadStored('h1', WEEK, TODAY, s)).toEqual(good());
  });

  it('a night that uses up a food round-trips with its point', () => {
    const withUseUp: StoredDraft = {
      ...good(),
      nights: [{ day: 'mon', kind: 'draft', mealId: 'ratatouille', isNew: false, addsCents: 1200, points: [{ key: 'use_up', points: 8, foods: ['zucchini'] }] }],
    };
    saveStored('h1', withUseUp);
    expect(loadStored('h1', WEEK, TODAY)).toEqual(withUseUp);
  });

  it('a night with a sale point round-trips with it', () => {
    const withSale: StoredDraft = {
      ...good(),
      nights: [{ day: 'mon', kind: 'draft', mealId: 'jambalaya', isNew: false, addsCents: 1200, points: [{ key: 'sale', points: 4, foods: ['chicken thighs'] }] }],
    };
    saveStored('h1', withSale);
    expect(loadStored('h1', WEEK, TODAY)).toEqual(withSale);
  });

  it('a draft stored before sale points existed still loads', () => {
    s.setItem(KEY, JSON.stringify({ savedAt: Date.now(), value: good() }));
    expect(loadStored('h1', WEEK, TODAY)).toEqual(good());
  });

  it('a draft stored before `spent` existed loads with none spent', () => {
    const older: Partial<StoredDraft> = good();
    delete older.spent;
    s.setItem(KEY, JSON.stringify({ savedAt: Date.now(), value: older }));
    expect(loadStored('h1', WEEK, TODAY)).toEqual({ ...good(), spent: [] });
  });

  it('clearStored removes it', () => {
    saveStored('h1', good());
    clearStored('h1', WEEK);
    expect(s.data.has(KEY)).toBe(false);
    expect(loadStored('h1', WEEK, TODAY)).toBeNull();
  });

  const rejected: [string, (d: StoredDraft) => unknown][] = [
    ['a draft from yesterday', (d) => ({ ...d, madeOn: '2026-11-29' })],
    ['another week', (d) => ({ ...d, weekStart: '2026-11-22' })],
    ['v: 2', (d) => ({ ...d, v: 2 })],
    ['a broken night', (d) => ({ ...d, nights: [{ day: 'someday', kind: 'draft' }] })],
    ['a broken fresh entry', (d) => ({ ...d, fresh: [{ option: { url: 'javascript:alert(1)' }, draft: null }] })],
    ['a new count that is not one', (d) => ({ ...d, newCount: 4 })],
    ['a cuisine that is not one', (d) => ({ ...d, answers: { nights: {}, shopLess: false, likes: { tastes: ['martian'], cravings: [], avoid: [] } } })],
  ];
  for (const [name, change] of rejected) {
    it(`${name} gives null and the key is removed`, () => {
      s.setItem(KEY, JSON.stringify({ savedAt: Date.now(), value: change(good()) }));
      expect(loadStored('h1', WEEK, TODAY, s)).toBeNull();
      expect(s.data.has(KEY)).toBe(false);
    });
  }

  it('text that is not JSON gives null and the key is removed', () => {
    s.setItem(KEY, '{not json');
    expect(loadStored('h1', WEEK, TODAY)).toBeNull();
    expect(s.data.has(KEY)).toBe(false);
  });

  it('nothing stored gives null; no storage at all gives null', () => {
    expect(loadStored('h1', WEEK, TODAY)).toBeNull();
    expect(loadStored('h1', WEEK, TODAY, null)).toBeNull();
  });

  it('never throws when storage does', () => {
    const boom = (): never => { throw new Error('no'); };
    const bad = { ...fakeStorage(), getItem: boom, setItem: boom, removeItem: boom };
    expect(loadStored('h1', WEEK, TODAY, bad)).toBeNull();
    expect(readNewCount(bad)).toBe(1);
    expect(() => writeNewCount(2, bad)).not.toThrow();
  });
});

describe('new recipes count', () => {
  it('defaults to 1 and ignores junk', () => {
    expect(readNewCount(fakeStorage())).toBe(1);
    expect(readNewCount(null)).toBe(1);
    for (const junk of ['4', '-1', '1.5', 'two', '', ' 2']) expect(readNewCount(fakeStorage({ [NEW_COUNT_KEY]: junk }))).toBe(1);
    expect(readNewCount(fakeStorage({ [NEW_COUNT_KEY]: '0' }))).toBe(0);
    expect(readNewCount(fakeStorage({ [NEW_COUNT_KEY]: '3' }))).toBe(3);
  });

  it('writeNewCount stores the digit', () => {
    const s = fakeStorage();
    writeNewCount(2, s);
    expect(s.data.get('basket:plan-new-count')).toBe('2');
    expect(readNewCount(s)).toBe(2);
  });
});

describe('likes', () => {
  const likes = { tastes: ['thai' as const, 'greek' as const], cravings: ['soup'], avoid: ['mushrooms'] };
  it('the same week brings all of it back; another week only the cuisines', () => {
    const s = fakeStorage();
    writeLikes('h1', WEEK, likes, s);
    expect(readLikes('h1', WEEK, s)).toEqual(likes);
    expect(readLikes('h1', '2026-12-06', s)).toEqual({ tastes: ['thai', 'greek'], cravings: [], avoid: [] });
    expect(readLikes('h2', WEEK, s)).toEqual({ tastes: [], cravings: [], avoid: [] });
  });
  it('nothing kept, or something broken: nothing liked yet', () => {
    expect(readLikes('h1', WEEK, fakeStorage())).toEqual({ tastes: [], cravings: [], avoid: [] });
    expect(readLikes('h1', WEEK, fakeStorage({ [likesKey('h1')]: '{oops' }))).toEqual({ tastes: [], cravings: [], avoid: [] });
  });
  it('a count of every night is kept too', () => {
    const s = fakeStorage();
    writeNewCount(7, s);
    expect(readNewCount(s)).toBe(7);
  });
});
