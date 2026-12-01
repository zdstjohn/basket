import { describe, expect, it } from 'vitest';
import {
  backOnLine, isAddedLine, noneLine, noOpenLine, outcomeLine, searchNote, USE_UP_COPY, usesLine, usesUpLine, usingLine,
} from '@/lib/use-up/words';

describe('use-it-up words', () => {
  it('says what this week is using up', () => {
    expect(usingLine(['zucchini'])).toBe('Using up: zucchini');
    expect(usingLine(['a', 'b', 'c'])).toBe('Using up: a, b, c');
    expect(usingLine(['a', 'b', 'c', 'd', 'e'])).toBe('Using up: a, b and 3 more');
    expect(usingLine(['zucchini', 'bell peppers', 'brie', 'kale'])).toBe('Using up: zucchini, bell peppers and 2 more');
  });
  it('says how many a dinner uses', () => {
    expect(usesLine(['zucchini', 'bell peppers', 'brie'])).toEqual({ strong: 'Uses 3:', rest: 'zucchini, bell peppers, brie' });
    expect(usesLine(['zucchini'])).toEqual({ strong: 'Uses 1:', rest: 'zucchini' });
  });
  it('says when no saved dinner uses them', () => {
    expect(noneLine(['zucchini'])).toBe('None of your saved dinners use zucchini.');
    expect(noneLine(['zucchini', 'brie'])).toBe('None of your saved dinners use zucchini or brie.');
    expect(noneLine(['a', 'b', 'c'])).toBe('None of your saved dinners use a, b or c.');
  });
  it('gives the search card line, three names at most', () => {
    expect(usesUpLine([])).toBeNull();
    expect(usesUpLine(['zucchini', 'brie'])).toEqual({ strong: 'Uses up:', rest: 'zucchini, brie' });
    expect(usesUpLine(['a', 'b', 'c'])).toEqual({ strong: 'Uses up:', rest: 'a, b, c' });
    expect(usesUpLine(['a', 'b', 'c', 'd'])).toEqual({ strong: 'Uses up:', rest: 'a, b, c…' });
  });
  it('says why no night is open', () => {
    expect(noOpenLine(true)).toBe('Every night this week has a dinner. Take one off to make room.');
    expect(noOpenLine(false)).toBe('No nights are left this week.');
  });
  it('says what the search link does', () => {
    expect(searchNote('thu')).toBe('Opens Thursday’s search with these typed in. Nothing is searched until you tap Search.');
  });
  it('says how adding a dinner went', () => {
    expect(outcomeLine('added', 'Ratatouille with brie', 'thu')).toBe('Added Ratatouille with brie to Thursday.');
    expect(outcomeLine('taken', 'Ratatouille with brie', 'thu')).toBe('Thursday was just taken. Try again.');
    expect(outcomeLine('already', 'Ratatouille with brie', 'thu')).toBe('Ratatouille with brie is already on Thursday.');
    expect(outcomeLine('gone', 'Ratatouille with brie', 'thu')).toBe('That dinner isn’t saved any more.');
    expect(outcomeLine('gone', 'Ratatouille with brie', 'thu')).toBe(USE_UP_COPY.gone);
    expect(outcomeLine('passed', 'Ratatouille with brie', 'thu')).toBe('Thursday has passed. Try again.');
  });
  it('says a food is back on the list', () => {
    expect(backOnLine('zucchini')).toBe('Zucchini is back on the list and off Use it up.');
    expect(backOnLine('bell peppers')).toBe('Bell peppers is back on the list and off Use it up.');
  });
  it('has the fixed copy, word for word', () => {
    expect(USE_UP_COPY).toEqual({
      title: 'Use it up', entryAsk: 'Something about to go bad?', entryLink: 'Use it up', change: 'Change',
      heading: 'What’s about to go bad?', addLabel: 'Add a food', add: 'Add', recent: 'From your recent lists',
      haveNote: 'For this week these count as “I have it” on your list, so you won’t buy them again.',
      empty: 'Add what won’t last, and we’ll find dinners that use it.',
      dinners: 'Dinners that use them', search: 'Search recipes with these',
      fullWeek: 'Every night this week has a dinner. Take one off to make room.',
      noNightsLeft: 'No nights are left this week.',
      full: 'That’s 12. Take one off to add another.', repeat: 'That’s already here.',
      offline: 'You’re offline. Connect to change this.', failed: 'That didn’t save. Try again.',
      offlineNeedIt: 'You’re offline. Connect to put this back on the list.',
      loadFailed: 'Couldn’t load this week.', gone: 'That dinner isn’t saved any more.',
      pick: 'Pick a different dinner', anyway: 'Add anyway',
    });
  });
  it('never words anything as a guarantee about allergies', () => {
    const bad = Object.values(USE_UP_COPY).filter((v) => /\bsafe\b|nut-free|allergen-free|free of|no allergens/i.test(v));
    expect(bad).toEqual([]);
  });

  it('knows a good add from every other answer to +, even for a dinner named "Added …"', () => {
    expect(isAddedLine(outcomeLine('added', 'Ratatouille with brie', 'thu'))).toBe(true);
    expect(isAddedLine(outcomeLine('added', 'Added sugar cookies', 'sun'))).toBe(true);
    for (const o of ['taken', 'already', 'gone', 'passed'] as const) {
      expect(isAddedLine(outcomeLine(o, 'Added sugar cookies', 'thu'))).toBe(false);
    }
    for (const say of [USE_UP_COPY.failed, USE_UP_COPY.offline, USE_UP_COPY.fullWeek, USE_UP_COPY.noNightsLeft]) {
      expect(isAddedLine(say)).toBe(false);
    }
  });
});
