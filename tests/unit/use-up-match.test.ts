import { describe, expect, it } from 'vitest';
import type { MealRow } from '@/lib/db/rows';
import type { Meal, Role } from '@/lib/domain/types';
import type { Verdict } from '@/lib/domain/verdicts';
import { jambalaya, pilaf, ratatouille } from '@/lib/fixtures/plan';
import { sharedIn } from '@/lib/recipes/search/overlap';
import {
  checkAdd, cleanUseUp, coveringFoods, coversItem, foodKey, foodLine, MAX_USE_UP, mealLines, rankByUse, recentFresh,
  RECENT_MAX, searchHref, usesFoods,
} from '@/lib/use-up/match';

const tofuSwap = { canonical: 'tofu', amountPerServing: 0.25, unit: 'lb', role: 'veg_protein' as const };

/** A saved-meal row as the database gives it, from a fixture meal. */
const row = (m: Meal, o: Partial<{ id: string; ingredients: unknown; veg_swap: unknown }> = {}): MealRow =>
  ({
    id: o.id ?? m.id,
    name: m.name,
    base_servings: m.baseServings,
    ingredients: o.ingredients ?? m.ingredients,
    veg_swap: o.veg_swap !== undefined ? o.veg_swap : m.vegSwap,
    everyone_vegetarian: m.everyoneVegetarian,
    is_favorite: true,
    person_changes: [],
    source_url: null,
    times_planned: 1,
  }) as unknown as MealRow;

const answer = (mealId: string, eatenOn: string, liked: number, of: number): Verdict => ({
  mealId,
  eatenOn,
  status: 'answered',
  votes: Object.fromEntries(Array.from({ length: of }, (_, i) => [`p${i}`, i < liked ? 'up' : 'down'])),
});

describe('coversItem (strict: what is not bought)', () => {
  it.each([
    ['spinach', 'baby spinach', 'produce', true], ['spinach', 'fresh spinach', 'produce', true],
    ['baby spinach', 'spinach', 'produce', true], ['zucchini', 'zucchini', 'produce', true],
    ['bell peppers', 'bell pepper', 'produce', true], ['peppers', 'bell peppers', 'produce', false],
    ['bell peppers', 'peppers', 'produce', false], ['cheese', 'feta cheese', 'dairy', false],
    ['feta', 'feta cheese', 'dairy', false], ['chicken', 'chicken thighs', 'meat', false],
    ['chicken thighs', 'boneless skinless chicken thighs', 'meat', true], ['cream', 'sour cream', 'dairy', false],
    ['cream', 'cream cheese', 'dairy', false], ['onion', 'green onions', 'produce', false],
    ['onions', 'yellow onion', 'produce', false], ['zucchini', 'zucchini noodles', 'produce', false],
    ['butter', 'butter', 'dairy', true], ['olive oil', 'extra virgin olive oil', 'pantry', false],
    ['fresh', 'fresh spinach', 'produce', false], ['', 'spinach', 'produce', false],
    ['tomatoes', 'diced tomatoes', 'pantry', false], ['tomatoes', 'tomatoes', 'produce', true],
    ['chicken', 'whole chicken', 'meat', false], ['spinach', 'frozen spinach', 'frozen', false],
    ['milk', 'whole milk', 'dairy', true], ['cheese', 'shredded cheese', 'dairy', true],
    ['garlic', 'minced garlic', 'produce', true], ['eggs', 'large eggs', 'dairy', true],
    ['milk', 'coconut milk', 'pantry', false], ['egg', 'egg noodles', 'pantry', false],
  ])('%s covers %s (%s) → %s', (food, canonical, role, yes) => expect(coversItem(food, { canonical, role: role as Role })).toBe(yes));

  // A prep word left in a row's name most likely means the packaged product (a can, a jar, a box), whatever role the
  // row was guessed to have: soft tomatoes never take the chili's canned tomatoes off the list.
  it.each([
    ['tomatoes', 'diced tomatoes', 'produce'], ['tomatoes', 'whole tomatoes', 'produce'],
    ['tomatoes', 'chopped tomatoes', 'produce'], ['spinach', 'chopped spinach', 'produce'],
    ['peaches', 'sliced peaches', 'produce'], ['olives', 'sliced olives', 'other'],
  ])('%s never covers the packaged %s (%s)', (food, canonical, role) => {
    expect(coversItem(food, { canonical, role: role as Role })).toBe(false);
  });

  // What this family types. "green onions" / "scallions" is a known miss: it costs one tap on "I have it".
  it.each([
    ['potato', 'sweet potato', 'produce', false], ['cream', 'ice cream', 'dairy', false],
    ['cream', 'heavy cream', 'dairy', false], ['lettuce', 'lettuce wraps', 'produce', false],
    ['egg', 'eggplant', 'produce', false], ['eggs', 'egg whites', 'dairy', false],
    ['green onions', 'scallions', 'produce', false], ['tomatoes', 'cherry tomatoes', 'produce', false],
    ['tomatoes', 'tomato sauce', 'produce', false], ['apple', 'pineapple', 'produce', false],
    ['butter', 'peanut butter', 'other', false], ['milk', 'almond milk', 'dairy', false],
    ['beans', 'green beans', 'produce', false], ['chicken', 'chicken broth', 'other', false],
    ['mangos', 'mangoes', 'produce', true], ['potatoes', 'baby potatoes', 'produce', true],
    ['carrots', 'baby carrots', 'produce', true], ['milk', '2% milk', 'dairy', true],
  ])('family input: %s covers %s (%s) → %s', (food, canonical, role, yes) => {
    expect(coversItem(food, { canonical, role: role as Role })).toBe(yes);
  });

  it.each([
    ['rice', 'rice', 'pantry', true], ['peas', 'peas', 'frozen', true], ['kidney beans', 'kidney bean', 'pantry', true],
    ['rice', 'brown rice', 'pantry', false], ['beans', 'black beans', 'pantry', false], ['quinoa', 'organic quinoa', 'pantry', false],
    // Fresh in the kitchen, a can or a jar on the list: bought.
    ['tomatoes', 'tomatoes', 'pantry', false], ['basil', 'basil', 'pantry', false], ['spinach', 'spinach', 'frozen', false],
  ])('a shelf or freezer row needs the very same words: %s covers %s (%s) → %s', (food, canonical, role, yes) => {
    expect(coversItem(food, { canonical, role: role as Role })).toBe(yes);
  });
  it('covers a row of any other kind as before', () => {
    expect(coversItem('rice', { canonical: 'rice', role: 'other' })).toBe(true);
  });
  it('keeps "whole" on a fish row and sets it aside on any other', () => {
    expect(coversItem('trout', { canonical: 'whole trout', role: 'fish' })).toBe(false);
    expect(coversItem('whole trout', { canonical: 'whole trout', role: 'fish' })).toBe(true);
    expect(coversItem('wheat bread', { canonical: 'whole wheat bread', role: 'bakery' })).toBe(true);
  });
  it('never covers a row with no words of its own', () => {
    expect(coversItem('spinach', { canonical: 'fresh', role: 'produce' })).toBe(false);
    expect(coversItem('2%', { canonical: '2%', role: 'dairy' })).toBe(false);
  });
  it('finds every spelling that covers a row', () => {
    expect(coveringFoods(['pepper', 'bell peppers', 'bell pepper'], { canonical: 'bell pepper', role: 'produce' })).toEqual(['bell peppers', 'bell pepper']);
    expect(coveringFoods(['spinach'], { canonical: 'frozen spinach', role: 'frozen' })).toEqual([]);
  });
});

describe('cleanUseUp and foodKey', () => {
  it('cleans what is typed', () => {
    expect(cleanUseUp('  Bell   Peppers ')).toBe('bell peppers');
    expect(cleanUseUp('   ')).toBeNull();
    expect(cleanUseUp('x'.repeat(41))).toBeNull();
    expect(cleanUseUp('x'.repeat(40))).toBe('x'.repeat(40));
    expect(cleanUseUp('jalapeño')).toBe('jalapeño');
    expect(cleanUseUp('jalapeño')).toBe('jalapeño');
  });
  it('gives plural and singular spellings one key, and no key to a food with no letters', () => {
    expect(foodKey('Bell Peppers')).toBe(foodKey('bell pepper'));
    expect(foodKey('2%')).toBe('');
  });
});

describe('checkAdd', () => {
  it('says no to a repeat by words, to a 13th food, and nothing to a food with no letters', () => {
    expect(checkAdd(['bell peppers'], 'Bell pepper')).toEqual({ say: 'That’s already here.' });
    expect(checkAdd(Array.from({ length: 12 }, (_, i) => `f${i}`), 'kale')).toEqual({ say: 'That’s 12. Take one off to add another.' });
    expect(checkAdd([], '  ')).toBeNull();
    expect(checkAdd(['7'], '2%')).toBeNull();
    expect(checkAdd([], '🥒')).toBeNull();
    expect(checkAdd([], '7')).toBeNull();
    expect(checkAdd([], 'Kale')).toEqual({ food: 'kale' });
  });
  it('allows the 12th food and refuses a food too long to keep', () => {
    expect(MAX_USE_UP).toBe(12);
    expect(checkAdd(Array.from({ length: 11 }, (_, i) => `f${i}`), 'kale')).toEqual({ food: 'kale' });
    expect(checkAdd([], 'x'.repeat(41))).toBeNull();
  });
});

describe('usesFoods and mealLines (generous: which dinners use them)', () => {
  it('finds dinners generously, basics included', () => {
    expect(usesFoods(['1 lb boneless chicken thighs', '2 tbsp butter'], ['chicken', 'butter', 'brie'])).toEqual(['chicken', 'butter']);
    expect(usesFoods(['2 bell peppers'], ['peppers'])).toEqual(['peppers']);
  });
  it('reads the vegetarian swap too', () => {
    const tacosTofu = { ...jambalaya, vegSwap: tofuSwap };
    expect(usesFoods(mealLines(tacosTofu), ['tofu'])).toEqual(['tofu']);
  });
  it('never says a dinner uses peppers or olives for its black pepper or olive oil', () => {
    expect(usesFoods(['black pepper'], ['peppers'])).toEqual([]);
    expect(usesFoods(['salt', 'black pepper', 'olive oil'], ['peppers', 'zucchini'])).toEqual([]);
    expect(usesFoods(['olive oil'], ['olives'])).toEqual([]);
    expect(usesFoods(['ground black pepper', 'bell pepper'], ['peppers'])).toEqual(['peppers']);
  });
  // A family typing "peppers" means bell or fresh peppers, never a spice. Raw recipe text and canonical names alike.
  it.each([
    ['cayenne pepper', false], ['red pepper flakes', false], ['crushed red pepper', false],
    ['1 tsp ground black pepper', false], ['lemon pepper', false], ['peppercorns', false],
    ['2 red bell peppers, sliced', true], ['1 jalapeño pepper', true],
    ['white pepper', false], ['ground pepper', false], ['whole black peppercorns', false], ['chili pepper flakes', false],
    ['1/2 tsp crushed red pepper flakes', false], ['salt and pepper to taste', false], ['Salt & pepper', false],
    ['Pepper, to taste', false], ['freshly cracked black pepper', false],
    ['bell pepper', true], ['red bell pepper', true], ['poblano peppers', true], ['1 red pepper, diced', true],
  ])('"%s" uses peppers → %s', (line, yes) => {
    expect(usesFoods([line], ['peppers'])).toEqual(yes ? ['peppers'] : []);
    expect(usesFoods([line], ['pepper'])).toEqual(yes ? ['pepper'] : []);
  });
  it('still finds a fresh pepper in a line that also has the spice', () => {
    expect(usesFoods(['black pepper', '2 poblano peppers'], ['peppers'])).toEqual(['peppers']);
    expect(usesFoods(['salt and pepper', '1 green bell pepper'], ['peppers'])).toEqual(['peppers']);
  });
  it('reads raw recipe text like the parsed names', () => {
    expect(usesFoods(['2 tbsp unsalted butter', '1 tsp kosher salt'], ['butter', 'olives'])).toEqual(['butter']);
    expect(usesFoods(['3 tbsp extra virgin olive oil'], ['olives', 'oil'])).toEqual(['oil']);
    expect(usesFoods(['1 (15 oz) can black beans, drained', '2 medium zucchini'], ['zucchini', 'black beans'])).toEqual(['zucchini', 'black beans']);
  });
  it.each([
    ['1 tsp ground black pepper', 'ground black pepper'],
    ['1 (15 oz) can black beans, drained', 'black beans, drained'],
    ['1½ cups milk', 'milk'], ['2-3 cloves garlic', 'garlic'], ['1 to 2 tsp cumin', 'cumin'],
    ['a pinch of salt', 'salt'], ['2 Tbsp. butter', 'butter'], ['8 oz brie', 'brie'],
    ['cloves', 'cloves'], ['2 large eggs', 'large eggs'], ['zucchini', 'zucchini'], ['  1 lime  ', 'lime'],
  ])('foodLine("%s") → "%s"', (raw, clean) => expect(foodLine(raw)).toBe(clean));
  it('still finds a basic in a basic line', () => {
    expect(usesFoods(['unsalted butter'], ['butter'])).toEqual(['butter']);
    expect(usesFoods(['olive oil'], ['oil'])).toEqual(['oil']);
    expect(usesFoods(['zucchini', 'unsalted butter'], ['butter', 'zucchini'])).toEqual(['butter', 'zucchini']);
    expect(rankByUse([row(pilaf, { ingredients: [...pilaf.ingredients, { canonical: 'unsalted butter', amount: 2, unit: 'tbsp', role: 'dairy' }] })], ['butter'], []).map((d) => d.used)).toEqual([['butter']]);
  });
  it('reads a food swapped in for one person', () => {
    const m: Meal = {
      ...pilaf,
      personChanges: [{ personId: 'p1', food: 'quinoa', action: 'swap', swap: { canonical: 'couscous', amountPerServing: 0.5, unit: 'cup', role: 'pantry' } }],
    };
    expect(mealLines(m)).toEqual(['broccolini', 'quinoa', 'couscous']);
  });
  it('sharedIn is what sharedFoods always did', () => {
    expect(sharedIn(['2 limes', '1 bunch cilantro', 'salt'], ['cilantro', 'lime', 'salt'])).toEqual(['cilantro', 'lime']);
    expect(sharedIn(['salt'], ['salt'], { keepBasics: true })).toEqual(['salt']);
  });
});

describe('recentFresh', () => {
  it('lists the fresh foods once each, minus basics, pantry and what is chosen, the swap after the lines', () => {
    expect(recentFresh([ratatouille, jambalaya], ['zucchini'])).toEqual([
      'eggplant', 'bell pepper', 'celery', 'brie', 'chicken thighs', 'andouille sausage', 'kidney beans',
    ]);
  });
  it('skips a food a chosen food covers or shares a key with', () => {
    expect(recentFresh([ratatouille], ['bell peppers', 'Eggplants'])).toEqual(['zucchini', 'celery', 'brie']);
    const babySpinach: Meal = { ...pilaf, ingredients: [{ canonical: 'Baby  Spinach', amount: 1, unit: 'bag', role: 'produce' }] };
    expect(recentFresh([babySpinach], ['spinach'])).toEqual([]);
    expect(recentFresh([babySpinach], [])).toEqual(['baby spinach']);
  });
  it('offers a food swapped in for one person, after the vegetarian swap', () => {
    const momsTofu: Meal = {
      ...jambalaya,
      personChanges: [
        { personId: 'mom', food: 'chicken thighs', action: 'swap', swap: tofuSwap },
        { personId: 'son', food: 'celery', action: 'leave_out' },
      ],
    };
    expect(recentFresh([momsTofu], [])).toEqual([
      'chicken thighs', 'andouille sausage', 'bell pepper', 'celery', 'kidney beans', 'tofu',
    ]);
    expect(recentFresh([momsTofu], ['tofu'])).not.toContain('tofu');
  });
  it('keeps at most eight', () => {
    expect(RECENT_MAX).toBe(8);
    const meals = Array.from({ length: 10 }, (_, i): Meal => ({
      ...pilaf, id: `m${i}`, ingredients: [{ canonical: `food${'abcdefghij'[i]}`, amount: 1, unit: 'each', role: 'produce' }],
    }));
    expect(recentFresh(meals, [])).toHaveLength(8);
  });
});

describe('rankByUse', () => {
  const foods = ['zucchini', 'bell peppers'];
  it('puts the dinner that uses most first and drops the ones that use none', () => {
    expect(rankByUse([row(pilaf), row(jambalaya), row(ratatouille)], foods, [])).toEqual([
      { row: row(ratatouille), used: ['zucchini', 'bell peppers'] },
      { row: row(jambalaya), used: ['bell peppers'] },
    ]);
  });
  it('drops a retired dinner', () => {
    const verdicts = [answer('ratatouille', '2026-11-20', 1, 5), answer('ratatouille', '2026-11-27', 1, 5)];
    expect(rankByUse([row(ratatouille), row(jambalaya)], foods, verdicts).map((d) => d.row.id)).toEqual(['jambalaya']);
  });
  it('breaks a tie in favorites order: liked before unanswered', () => {
    const verdicts = [answer('jambalaya', '2026-11-27', 5, 5)];
    expect(rankByUse([row(ratatouille), row(jambalaya)], ['bell peppers'], verdicts).map((d) => d.row.id)).toEqual(['jambalaya', 'ratatouille']);
    expect(rankByUse([row(ratatouille), row(jambalaya)], ['bell peppers'], []).map((d) => d.row.id)).toEqual(['ratatouille', 'jambalaya']);
  });
  it('drops a dinner with no ingredients', () => {
    expect(rankByUse([row(ratatouille, { id: 'empty', ingredients: [], veg_swap: { ...tofuSwap, canonical: 'zucchini' } })], foods, [])).toEqual([]);
  });
  it('lists a dinner whose only use is its vegetarian swap', () => {
    expect(rankByUse([row(jambalaya, { veg_swap: tofuSwap })], ['tofu'], [])).toEqual([{ row: row(jambalaya, { veg_swap: tofuSwap }), used: ['tofu'] }]);
  });
  it('keeps a dinner with an allergen: it is listed with its flags, never hidden', () => {
    // The household's allergies play no part here: ranking has no people to check against.
    expect(rankByUse([row(ratatouille)], ['brie'], []).map((d) => d.used)).toEqual([['brie']]);
  });
});

describe('searchHref', () => {
  it('opens the night’s search with the foods typed in', () => {
    expect(searchHref({ day: 'thu', slot: 'dinner', foods: ['zucchini', 'bell peppers', 'brie'] })).toBe(
      '/week/add?day=thu&slot=dinner&q=zucchini%20bell%20peppers%20brie',
    );
  });
  it('takes the first three foods at most', () => {
    expect(searchHref({ day: 'mon', slot: 'dinner', foods: ['a', 'b', 'c', 'd', 'e'] })).toBe('/week/add?day=mon&slot=dinner&q=a%20b%20c');
  });
  it('takes only as many as fit in 80 characters', () => {
    const forty = (c: string) => c.repeat(40);
    expect(searchHref({ day: 'mon', slot: 'dinner', foods: [forty('a'), forty('b'), forty('c')] })).toBe(`/week/add?day=mon&slot=dinner&q=${forty('a')}`);
    const thirtyNine = (c: string) => c.repeat(39);
    expect(searchHref({ day: 'mon', slot: 'dinner', foods: [thirtyNine('a'), forty('b'), 'c'] })).toBe(
      `/week/add?day=mon&slot=dinner&q=${thirtyNine('a')}%20${forty('b')}`,
    );
  });
  it('encodes what is typed', () => {
    expect(searchHref({ day: 'fri', slot: 'dinner', foods: ['jalapeño', 'half & half'] })).toBe(
      '/week/add?day=fri&slot=dinner&q=jalape%C3%B1o%20half%20%26%20half',
    );
  });
});
