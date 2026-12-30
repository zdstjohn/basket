import { describe, expect, it } from 'vitest';
import { allPicked, picksIn, turnOf, turnTitle } from '@/lib/plan/kids-words';
import { everyNote, newSumLine } from '@/lib/plan/ask-words';
import { whyLists } from '@/lib/domain/plan-words';

describe('the words of the kids’ pick', () => {
  it('name the kid', () => {
    expect(turnTitle('Maya')).toBe('Maya, pick a dinner');
    expect(turnOf('Theo')).toBe('Theo’s turn');
  });
  it('say how many picks are in', () => {
    expect(picksIn([], 3)).toBeNull();
    expect(picksIn(['Maya'], 3)).toBe('Maya’s pick is in.');
    expect(picksIn(['Maya', 'Theo'], 2)).toBe('Both kids’ picks are in.');
    expect(picksIn(['Maya', 'Theo'], 3)).toBe('Two kids’ picks are in.');
    expect(picksIn(['Maya', 'Theo', 'June'], 3)).toBe('All three kids’ picks are in.');
  });
  it('say when everyone has picked', () => {
    expect(allPicked(['Maya'])).toEqual({ title: 'Maya has picked', sub: 'It goes into your week.' });
    expect(allPicked(['Maya', 'Theo']).sub).toBe('Both go into your week.');
    expect(allPicked(['Maya', 'Theo', 'June']).sub).toBe('All three go into your week.');
  });
  it('lead Why this dinner', () => {
    const ctx = { day: 'mon' as const, people: [], verdict: null, lastHad: null, minutes: null, loved: null, drafted: 1, priciest: false, pickedBy: 'Maya' };
    expect(whyLists([{ key: 'favorite', points: 12 }], ctx).forIt[0]).toBe('Maya picked it');
  });
  it('count their dinners apart from the new recipes', () => {
    expect(newSumLine(7, 0, 2)).toBe('5 new recipes and 2 kids’ picks');
    expect(newSumLine(7, 3, 1)).toBe('6 new recipes and a kid’s pick, around the 3 foods you have');
    expect(newSumLine(7, 0)).toBe('7 new recipes');
    expect(everyNote(5, [], true)).toBe('One for each of the 5 nights the kids didn’t pick.');
  });
});
