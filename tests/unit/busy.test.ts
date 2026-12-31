import { describe, expect, it } from 'vitest';
import {
  busyChoice,
  busyDays,
  cleanDays,
  QUICK_LABEL,
  quickReason,
  titleSaysMakeAhead,
  withChoice,
} from '@/lib/domain/busy';

describe('busy nights', () => {
  it('cleans what the database hands back', () => {
    expect(cleanDays(['thu', 'tue', 'tue', 'someday', 5, null])).toEqual(['tue', 'thu']);
    expect(cleanDays(null)).toEqual([]);
    expect(cleanDays('tue')).toEqual([]);
    expect(busyDays(['tue'], ['thu', 'tue'])).toEqual(['tue', 'thu']);
    expect(busyDays(undefined, undefined)).toEqual([]);
  });
  it('reads and sets one night', () => {
    expect(busyChoice('tue', ['tue'], ['tue'])).toBe('every');
    expect(busyChoice('thu', ['tue'], ['thu'])).toBe('week');
    expect(busyChoice('fri', ['tue'], ['thu'])).toBe('no');
    expect(withChoice(['tue'], ['thu'], 'thu', 'every')).toEqual({ every: ['tue', 'thu'], thisWeek: [] });
    expect(withChoice(['tue'], ['thu'], 'tue', 'week')).toEqual({ every: [], thisWeek: ['tue', 'thu'] });
    expect(withChoice(['tue'], ['thu'], 'tue', 'no')).toEqual({ every: [], thisWeek: ['thu'] });
    expect(withChoice([], [], 'sat', 'no')).toEqual({ every: [], thisWeek: [] });
  });
  it.each([
    [{ totalMinutes: 30, method: null, makeAhead: false }, 'minutes'],
    [{ totalMinutes: 31, method: null, makeAhead: false }, null],
    [{ totalMinutes: null, method: null, makeAhead: false }, null],
    [{ totalMinutes: 0, method: null, makeAhead: false }, null],
    [{ totalMinutes: 480, method: 'slow_cooker', makeAhead: false }, 'slow_cooker'],
    [{ totalMinutes: 20, method: 'slow_cooker', makeAhead: true }, 'minutes'],
    [{ totalMinutes: 70, method: 'oven', makeAhead: true }, 'make_ahead'],
    [{ totalMinutes: 70, method: 'grill', makeAhead: false }, null],
  ])('quick: %o → %s', (facts, want) => expect(quickReason(facts)).toBe(want));
  it('reads make-ahead from a title', () => {
    expect(['Make-ahead breakfast burritos', 'Overnight oats', 'Freezer-friendly chili', 'Grilled cheese'].map(titleSaysMakeAhead)).toEqual([true, true, true, false]);
  });
});

describe('no-cook and dashes', () => {
  it('a no-cook dinner is quick even without minutes, and says so', () => {
    expect(quickReason({ totalMinutes: null, method: 'no_cook', makeAhead: false })).toBe('no_cook');
    expect(quickReason({ totalMinutes: 45, method: 'no_cook', makeAhead: false })).toBe('no_cook');
    expect(quickReason({ totalMinutes: 15, method: 'no_cook', makeAhead: false })).toBe('minutes');
    expect(quickReason({ totalMinutes: null, method: 'no_cook', makeAhead: true })).toBe('no_cook');
    expect(QUICK_LABEL.no_cook).toBe('No cooking');
  });
  it('reads make-ahead through any dash and the non-breaking hyphen', () => {
    for (const dash of ['\u2010', '\u2011', '\u2012', '\u2013', '\u2014', '\u2015', '\u2212', '\uFE63', '\uFF0D']) {
      expect(titleSaysMakeAhead(`Make${dash}ahead burritos`)).toBe(true);
    }
    expect(titleSaysMakeAhead('Grilled cheese')).toBe(false);
  });
});

