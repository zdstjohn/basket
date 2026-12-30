import { describe, expect, it } from 'vitest';
import { alreadyLine, countLine, normalDetail, sumLine } from '@/lib/plan/ask-words';

describe('the questions’ lines', () => {
  it('count dinners that use the foods', () => {
    expect([0, 1, 9].map(countLine)).toEqual([
      'None of your dinners use these yet', '1 of your dinners uses these', '9 of your dinners use these',
    ]);
  });
  it('sum up the answers', () => {
    expect(sumLine(6, 6)).toBe('6 dinners, around the 6 foods you have');
    expect(sumLine(1, 1)).toBe('1 dinner, around the food you have');
    expect(sumLine(3, 0)).toBe('3 dinners');
  });
  it('name the nights that already have a dinner', () => {
    expect(alreadyLine([])).toBeNull();
    expect(alreadyLine(['sun'])).toBe('Sunday already has a dinner.');
    expect(alreadyLine(['sun', 'mon', 'fri'])).toBe('Sunday, Monday and Friday already have dinners.');
  });
  it('name the budget', () => expect(normalDetail('$200')).toBe('Family favorites first, within your $200'));
  it('leave favorites out when every dinner is new', () => expect(normalDetail('$200', true)).toBe('Within your $200'));
});
