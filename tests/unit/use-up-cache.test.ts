// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { saveDraft } from '@/lib/drafts';
import { rememberedWeek, rememberWeek, saveListCache } from '@/lib/list/offline';
import { cachedUseUp } from '@/lib/use-up/cache';

const H = 'house-1';
const START = '2026-11-29';

beforeEach(() => localStorage.clear());

describe('the weeks this phone remembers', () => {
  const NEXT = '2026-12-06';
  it('keeps this week and next week side by side', () => {
    rememberWeek({ householdId: H, weekStart: START, id: 'week-1' }, false);
    rememberWeek({ householdId: H, weekStart: NEXT, id: 'week-2' }, true);
    expect(rememberedWeek(H, START)).toBe('week-1');
    expect(rememberedWeek(H, NEXT)).toBe('week-2');
    expect(rememberedWeek('house-2', NEXT)).toBeNull();
  });
  it('on Sunday, the list kept as next week opens as this week with no signal', () => {
    rememberWeek({ householdId: H, weekStart: NEXT, id: 'week-2' }, true);
    saveListCache('week-2', { weekId: 'week-2', useUp: ['brie'] });
    expect(cachedUseUp(H, NEXT)).toEqual(['brie']);
  });
});

describe('cachedUseUp', () => {
  it('a remembered week for this household and week start, with a cached list → its foods', () => {
    saveDraft('list-week', { householdId: H, weekStart: START, id: 'week-1' });
    saveListCache('week-1', { weekId: 'week-1', useUp: ['zucchini'] });
    expect(cachedUseUp(H, START)).toEqual(['zucchini']);
  });
  it('another household’s remembered week → null', () => {
    saveDraft('list-week', { householdId: 'house-2', weekStart: START, id: 'week-1' });
    saveListCache('week-1', { weekId: 'week-1', useUp: ['zucchini'] });
    expect(cachedUseUp(H, START)).toBeNull();
  });
  it('another week start → null', () => {
    saveDraft('list-week', { householdId: H, weekStart: '2026-11-22', id: 'week-0' });
    saveListCache('week-0', { weekId: 'week-0', useUp: ['zucchini'] });
    expect(cachedUseUp(H, START)).toBeNull();
  });
  it('no remembered week → null', () => {
    expect(cachedUseUp(H, START)).toBeNull();
  });
  it('a remembered week with no cached list → null', () => {
    saveDraft('list-week', { householdId: H, weekStart: START, id: 'week-1' });
    expect(cachedUseUp(H, START)).toBeNull();
  });
  it('a cache from before Use it up (no useUp) → []', () => {
    saveDraft('list-week', { householdId: H, weekStart: START, id: 'week-1' });
    saveListCache('week-1', { weekId: 'week-1' });
    expect(cachedUseUp(H, START)).toEqual([]);
  });
});
