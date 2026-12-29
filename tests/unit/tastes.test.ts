import { describe, expect, it } from 'vitest';
import { shareOut, takeTurns, TASTE_LABEL, TASTES } from '@/lib/domain/tastes';

describe('shareOut', () => {
  it('shares seven dinners between four tastes as evenly as they divide', () => {
    expect(shareOut(['italian', 'mexican', 'thai', 'indian'], 7).map((s) => s.want)).toEqual([2, 2, 2, 1]);
  });
  it('one taste gives them all; none, or no dinners, give nothing', () => {
    expect(shareOut(['thai'], 7)).toEqual([{ taste: 'thai', want: 7 }]);
    expect(shareOut([], 7)).toEqual([]);
    expect(shareOut(['thai'], 0)).toEqual([]);
  });
  it('a taste given twice counts once', () => {
    expect(shareOut(['thai', 'thai', 'greek'], 4)).toEqual([{ taste: 'thai', want: 2 }, { taste: 'greek', want: 2 }]);
  });
  it('more tastes than dinners: only as many as dinners, and every taste gets its week', () => {
    expect(shareOut(TASTES, 2, 0).map((s) => s.taste)).toEqual(['italian', 'mexican']);
    expect(shareOut(TASTES, 2, 14).map((s) => s.taste)).toEqual(['southern', 'italian']);
    const seen = new Set(TASTES.flatMap((_, turn) => shareOut(TASTES, 2, turn).map((s) => s.taste)));
    expect(seen.size).toBe(TASTES.length);
  });
  it('always adds up to the dinners wanted', () => {
    for (let n = 1; n <= TASTES.length; n++) for (let want = 1; want <= 7; want++) {
      expect(shareOut(TASTES.slice(0, n), want, 3).reduce((a, s) => a + s.want, 0)).toBe(want);
    }
  });
});

it('takeTurns goes round the lists until all are empty', () => {
  expect(takeTurns([['a1', 'a2', 'a3'], ['b1'], [], ['c1', 'c2']])).toEqual(['a1', 'b1', 'c1', 'a2', 'c2', 'a3']);
  expect(takeTurns([])).toEqual([]);
});

it('every taste has a name to show', () => {
  expect(TASTES).toHaveLength(15);
  for (const t of TASTES) expect(TASTE_LABEL[t]).toBeTruthy();
});
