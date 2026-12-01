// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { saveDraft } from '@/lib/drafts';
import { saveListCache } from '@/lib/list/offline';
import { cachedUseUp } from '@/lib/use-up/cache';

const H = 'house-1';
const START = '2026-11-29';

beforeEach(() => localStorage.clear());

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
