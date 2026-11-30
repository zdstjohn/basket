import { describe, expect, it } from 'vitest';
import {
  cleanCount, cleanFacts, cleanMinutes, cleanRating, cleanSteps, cookMethod, factsLine, METHOD_LABEL,
} from '@/lib/domain/method';
import type { MealFacts } from '@/lib/domain/types';

const none: MealFacts = {
  steps: null, totalMinutes: null, method: null, makeAhead: false, rating: null, ratingCount: null, likes: null,
};

describe('cookMethod', () => {
  it.each([
    ['Slow-cooker three-bean chili', null, 'slow_cooker'],
    ['White bean soup', ['Simmer 20 minutes over medium heat.'], 'stovetop'],
    ['Ratatouille with brie', ['Preheat the oven to 375°F.', 'Simmer the sauce.'], 'oven'],
    ['Instant Pot dal', null, 'pressure_cooker'],
    ['Grilled cheese', ['Cook in a skillet until golden.'], 'stovetop'],
    ['Grilled vegetable skewers', ['Grill 10 minutes.'], 'grill'],
    ['No-cook summer rolls', null, 'no_cook'],
    ['Mystery', null, null],
  ] as const)('%s → %s', (title, steps, want) => expect(cookMethod(title, steps ? [...steps] : null)).toBe(want));

  it('reads the title before the steps', () => {
    expect(cookMethod('Crockpot beef stew', ['Boil the potatoes.'])).toBe('slow_cooker');
    expect(cookMethod('Skillet lasagna', ['Bake 20 minutes.'])).toBe('stovetop');
  });

  it('says "No cooking" only from the title', () => {
    expect(cookMethod('Summer rolls', ['No cook needed, just roll them.'])).toBeNull();
  });
});

describe('cleaners', () => {
  it('labels every method', () => {
    expect(METHOD_LABEL).toEqual({
      stovetop: 'Stovetop', oven: 'Oven', slow_cooker: 'Slow cooker', pressure_cooker: 'Pressure cooker',
      grill: 'Grill', no_cook: 'No cooking',
    });
  });

  it('cleans steps', () => {
    expect(cleanSteps(['<b>Chop</b>  the onion.', '', 5, 'x'.repeat(5000)])).toEqual(['Chop the onion.', 'x'.repeat(1000)]);
    expect(cleanSteps(Array.from({ length: 300 }, (_, i) => `Step ${i}`))).toHaveLength(60);
    expect(cleanSteps([])).toBeNull();
    expect(cleanSteps(['<p></p>', '   '])).toBeNull();
    expect(cleanSteps(['Melt the <b>butter</b>.', 'Mix<br>well.'])).toEqual(['Melt the butter.', 'Mix well.']);
    expect(cleanSteps(['Cook ( about 5 minutes ) until soft.', 'Mélangez !', 'Fry <i>briefly</i> !']))
      .toEqual(['Cook ( about 5 minutes ) until soft.', 'Mélangez !', 'Fry briefly !']);
    expect(cleanSteps('nope')).toBeNull();
  });

  it('keeps a lone angle bracket that is not a tag', () => {
    expect(cleanSteps(['Cook until it reads < 200 degrees.'])).toEqual(['Cook until it reads < 200 degrees.']);
  });

  it('caps all the steps together, in any alphabet', () => {
    expect(cleanSteps(Array.from({ length: 60 }, () => 'é'.repeat(1000)))).toHaveLength(30);
  });

  it('keeps only believable times', () => {
    expect([0, -5, 40.4, 2880, 4320, NaN, '40'].map(cleanMinutes)).toEqual([null, null, 40, 2880, null, null, null]);
  });

  it('cleans ratings and counts', () => {
    expect([4.66, 5, 0, 8.5, 92, -1, NaN, '4.5'].map(cleanRating)).toEqual([4.7, 5, 0, null, null, null, null, null]);
    expect([812, 812.5, 0, -3, 3e9, NaN, '12'].map(cleanCount)).toEqual([812, 812, 0, null, null, null, null]);
  });

  it('cleans every fact in one place', () => {
    expect(cleanFacts({ steps: ['<i>Stir.</i>'], totalMinutes: 4320, method: 'microwave', rating: 9.2, ratingCount: 812.5, likes: -1 }))
      .toEqual({ steps: ['Stir.'], totalMinutes: null, method: null, makeAhead: false, rating: null, ratingCount: 812, likes: null });
    expect(cleanFacts({})).toEqual(none);
    expect(cleanFacts({ method: 'oven', makeAhead: true }).method).toBe('oven');
    expect(cleanFacts({ makeAhead: 'yes' }).makeAhead).toBe(false);
  });
});

describe('factsLine', () => {
  it('writes the facts line', () => {
    expect(factsLine({ ...none, totalMinutes: 40, method: 'stovetop', rating: 4.7, ratingCount: 812 }, 'Budget Bytes'))
      .toBe('40 min · Stovetop · ★ 4.7 from 812 ratings');
    expect(factsLine({ ...none, likes: 2340 }, null)).toBe('♥ 2,340 likes');
    expect(factsLine(none, null)).toBeNull();
  });

  it('counts one rating, and a rating without a count', () => {
    expect(factsLine({ ...none, rating: 5, ratingCount: 1 }, null)).toBe('★ 5 from 1 rating');
    expect(factsLine({ ...none, rating: 4.7 }, null)).toBe('★ 4.7');
    expect(factsLine({ ...none, rating: 4.7, ratingCount: 1203, likes: 9 }, null)).toBe('★ 4.7 from 1,203 ratings');
    expect(factsLine({ ...none, totalMinutes: 90, method: 'slow_cooker' }, null)).toBe('1 hr 30 min · Slow cooker');
  });
});
