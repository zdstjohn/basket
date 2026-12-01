import { describe, expect, it } from 'vitest';
import { cardLines } from '@/components/flags/FlagLines';
import type { MealRow } from '@/lib/db/rows';
import { fakeSiteOptions } from '@/lib/recipes/search/fake';
import { hiddenLine, mealQuick, optionQuick, quickSplit, slowNote } from '@/lib/recipes/search/quick';
import { tacosRow } from './leftover-fixtures';

const row = (o: Partial<MealRow>): MealRow => ({ ...tacosRow, ...o });

describe('optionQuick', () => {
  it('reads the five chili fixtures', () => {
    const chili = fakeSiteOptions('chili');
    expect(chili.map((o) => o.title)).toEqual([
      'Weeknight bean chili',
      'Slow-cooker three-bean chili',
      'Sunday chili',
      'Chili with no clock',
      'Make-ahead chili bake',
    ]);
    expect(chili.map(optionQuick)).toEqual(['minutes', 'slow_cooker', null, null, 'make_ahead']);
  });
  it('reads the slow cooker from the steps when the title says nothing', () => {
    expect(optionQuick({ title: 'Pulled pork', totalMinutes: 480, steps: ['Cook on low in the slow cooker for 8 hours.'] })).toBe(
      'slow_cooker',
    );
  });
  it('30 minutes is quick and 31 is not', () => {
    expect(optionQuick({ title: 'Soup', totalMinutes: 30, steps: [] })).toBe('minutes');
    expect(optionQuick({ title: 'Soup', totalMinutes: 31, steps: [] })).toBeNull();
  });
});

describe('mealQuick', () => {
  it('reads the saved facts', () => {
    expect(
      [
        row({ total_minutes: 30 }),
        row({ make_ahead: true, total_minutes: 70 }),
        row({ method: 'slow_cooker' }),
        row({}),
      ].map(mealQuick),
    ).toEqual(['minutes', 'make_ahead', 'slow_cooker', null]);
  });
  it('reads make-ahead from the name too', () => {
    expect(mealQuick(row({ name: 'Freezer burritos', total_minutes: 90 }))).toBe('make_ahead');
  });
});

describe('quickSplit', () => {
  const items = ['a', 'b', 'c', 'd'];
  const reason = (s: string) => (s === 'b' || s === 'd' ? ('minutes' as const) : null);
  it('shows everything when off', () => {
    expect(quickSplit(items, reason, false)).toEqual({ shown: items, hidden: 0 });
  });
  it('keeps only the quick ones, in order, when on', () => {
    expect(quickSplit(items, reason, true)).toEqual({ shown: ['b', 'd'], hidden: 2 });
  });
});

describe('hiddenLine', () => {
  it('says nothing when nothing is hidden', () => {
    expect(hiddenLine('results', 3, 0)).toBeNull();
    expect(hiddenLine('favorites', 3, 0)).toBeNull();
  });
  it('words the results', () => {
    expect(hiddenLine('results', 0, 4)).toEqual({
      text: 'None of these 4 are quick, or they don’t say how long they take.',
      action: 'Show all 4',
    });
    expect(hiddenLine('results', 0, 1)).toEqual({ text: 'This one isn’t quick, or doesn’t say how long it takes.', action: 'Show all 1' });
    expect(hiddenLine('results', 3, 2)).toEqual({ text: '2 more take longer, or don’t say how long.', action: 'Show all 5' });
    expect(hiddenLine('results', 3, 1)).toEqual({ text: '1 more takes longer, or doesn’t say how long.', action: 'Show all 4' });
  });
  it('words the favorites', () => {
    expect(hiddenLine('favorites', 0, 2)).toEqual({ text: 'None of your favorites are marked quick yet.', action: 'Show all 2' });
    expect(hiddenLine('favorites', 1, 1)).toEqual({ text: '1 of your 2 favorites are quick.', action: 'Show all 2' });
  });
});

describe('slowNote', () => {
  const oven = row({ total_minutes: 70, method: 'oven' });
  it('is only for a slow dinner with a time on a busy night', () => {
    expect(slowNote(oven, false)).toBeNull();
    expect(slowNote(row({ total_minutes: 25 }), true)).toBeNull();
    expect(slowNote(oven, true)).toBe('1 hr 10 min');
    expect(slowNote(row({}), true)).toBeNull();
  });
});

describe('the quick line on a card', () => {
  it('comes first and is dropped after shares and made', () => {
    expect(cardLines({ quick: true, shares: true, made: true, allergy: true, dislike: true })).toEqual(['quick', 'allergy', 'dislike']);
    expect(cardLines({ quick: true, shares: true, made: false, allergy: false, dislike: false })).toEqual(['quick', 'shares']);
    expect(cardLines({ quick: true, shares: true, made: true, allergy: true, dislike: false })).toEqual(['quick', 'made', 'allergy']);
  });
});
