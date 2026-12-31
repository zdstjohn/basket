import { describe, expect, it } from 'vitest';
import {
  backOnLine, noneLine, noOpenLine, outcomeLine, USE_UP_COPY, usesUpLine,
} from '@/lib/use-up/words';

describe('use-it-up words', () => {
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
  it('says how adding a dinner went', () => {
    expect(outcomeLine('added', 'Ratatouille with brie', 'thu')).toBe('Added Ratatouille with brie to Thursday.');
    expect(outcomeLine('taken', 'Ratatouille with brie', 'thu')).toBe('Thursday was just taken. Try again.');
    expect(outcomeLine('already', 'Ratatouille with brie', 'thu')).toBe('Ratatouille with brie is already on Thursday.');
    expect(outcomeLine('gone', 'Ratatouille with brie', 'thu')).toBe('That dinner isn’t saved any more.');
    expect(outcomeLine('gone', 'Ratatouille with brie', 'thu')).toBe(USE_UP_COPY.gone);
    expect(outcomeLine('passed', 'Ratatouille with brie', 'thu')).toBe('Thursday has passed. Try again.');
  });
  it('says a food is back on the list', () => {
    expect(backOnLine('zucchini')).toBe('Zucchini is back on the list.');
    expect(backOnLine('bell peppers')).toBe('Bell peppers is back on the list.');
  });
  it('never words anything as a guarantee about allergies', () => {
    const bad = Object.values(USE_UP_COPY).filter((v) => /\bsafe\b|nut-free|allergen-free|free of|no allergens/i.test(v));
    expect(bad).toEqual([]);
  });
});
