import { describe, expect, it } from 'vitest';
import type { IngredientLine, Role } from '@/lib/domain/types';
import {
  aheadLine,
  byTime,
  cleanDone,
  cleanPrep,
  clockWords,
  dinnerClock,
  findPrep,
  hoursWords,
  newPrepItem,
  type PrepItem,
} from '@/lib/domain/prep';

describe('prep', () => {
  const ing = (canonical: string, role: Role, note?: string): IngredientLine => ({ canonical, amount: 1, unit: 'each', role, note });
  const base = { name: 'Dinner', steps: null, ingredients: [], method: null, totalMinutes: null };
  const row = (p: PrepItem) => [p.id, p.text, p.when, p.hours];
  it.each([
    // thaw: only when the recipe says so (controller ruling)
    ['thaw named in a step', { ...base, steps: ['Thaw the shrimp overnight in the fridge.'], ingredients: [ing('shrimp', 'fish')] }, [['thaw', 'Move the shrimp from the freezer to the fridge', 'night_before', null]]],
    ['defrost, food from the frozen ingredient', { ...base, steps: ['Defrost overnight.'], ingredients: [ing('frozen chicken thighs', 'meat')] }, [['thaw', 'Move the chicken thighs from the freezer to the fridge', 'night_before', null]]],
    ['frozen in the note, and a thaw step', { ...base, steps: ['Let it thaw in the fridge overnight.'], ingredients: [ing('cod fillets', 'fish', 'frozen')] }, [['thaw', 'Move the cod fillets from the freezer to the fridge', 'night_before', null]]],
    ['move to the fridge', { ...base, steps: ['Move the veggie burgers from the freezer to the fridge the night before.'], ingredients: [ing('frozen veggie burgers', 'veg_protein')] }, [['thaw', 'Move the veggie burgers from the freezer to the fridge', 'night_before', null]]],
    ['frozen chicken with no thaw step', { ...base, ingredients: [ing('frozen chicken thighs', 'meat')] }, []],
    ['frozen nuggets cook from frozen', { ...base, steps: ['Bake 15 minutes.'], ingredients: [ing('frozen chicken nuggets', 'meat')] }, []],
    ['frozen fish sticks', { ...base, ingredients: [ing('frozen fish sticks', 'fish')] }, []],
    ['frozen pizza', { ...base, ingredients: [ing('frozen pepperoni pizza', 'frozen')] }, []],
    ['frozen edamame', { ...base, ingredients: [ing('frozen edamame', 'veg_protein')] }, []],
    ['veggie burgers cooked from frozen', { ...base, steps: ['Cook the veggie burgers from frozen, no need to thaw.'], ingredients: [ing('frozen veggie burgers', 'veg_protein')] }, []],
    ['frozen peas are not a thaw', { ...base, ingredients: [ing('frozen peas', 'frozen')] }, []],
    ['marinate 4 hours', { ...base, steps: ['Marinate the tofu for at least 4 hours.'], ingredients: [ing('extra firm tofu', 'veg_protein')] }, [['marinate', 'Marinate the tofu', 'hours_before', 4]]],
    ['marinate overnight', { ...base, steps: ['Marinate the chicken overnight.'], ingredients: [ing('chicken thighs', 'meat')] }, [['marinate', 'Marinate the chicken', 'night_before', null]]],
    ['marinate 20 minutes is cooking', { ...base, steps: ['Marinate the shrimp for 20 minutes.'], ingredients: [ing('shrimp', 'fish')] }, []],
    ['marinate 4 to 24 hours', { ...base, steps: ['Marinate 4 to 24 hours.'], ingredients: [ing('chicken thighs', 'meat')] }, [['marinate', 'Marinate the chicken thighs', 'night_before', null]]],
    ['soak overnight', { ...base, steps: ['Soak the dried beans overnight, then drain.'] }, [['soak', 'Soak the dried beans', 'night_before', null]]],
    ['soak 1 1/2 hours', { ...base, steps: ['Soak the cashews in hot water for 1 1/2 hours.'] }, [['soak', 'Soak the cashews', 'hours_before', 1.5]]],
    ['soak with a long phrase falls back', { ...base, steps: ['Soak everything you set aside earlier in the big bowl overnight.'] }, [['soak', 'Soak what the recipe says to', 'night_before', null]]],
    ['slow cooker: low time wins', { ...base, method: 'slow_cooker' as const, steps: ['Cook on low for 6 to 8 hours or high for 3 to 4 hours.'] }, [['slow', 'Start the slow cooker', 'hours_before', 8]]],
    ['slow cooker from the title alone', { ...base, name: 'Slow-cooker three-bean chili' }, [['slow', 'Start the slow cooker', 'hours_before', 8]]],
    ['slow cooker from the total time', { ...base, method: 'slow_cooker' as const, totalMinutes: 380 }, [['slow', 'Start the slow cooker', 'hours_before', 6.5]]],
    ['slow cooker clamped', { ...base, name: 'Crockpot beans', steps: ['Cook on low for 14 hours.'] }, [['slow', 'Start the slow cooker', 'hours_before', 12]]],
    ['a day ahead', { ...base, steps: ['Make the dough the day before and chill it. Roll it out on a floured board.'] }, [['other', 'Make the dough the day before and chill it.', 'night_before', null]]],
    ['leftovers keep overnight is not prep', { ...base, steps: ['Leftovers keep overnight in the fridge.'] }, []],
    ['nothing', { ...base, steps: ['Simmer 20 minutes.'], ingredients: [ing('white beans', 'veg_protein')] }, []],
  ])('findPrep: %s', (_n, input, want) => expect(findPrep(input).map(row)).toEqual(want));

  it('finds several, in a fixed order', () => {
    const got = findPrep({ ...base, name: 'Slow cooker chili', steps: ['Thaw the ground beef overnight.', 'Soak the dried beans overnight.', 'Cook on low for 8 hours.'], ingredients: [ing('frozen ground beef', 'meat')] });
    expect(got.map((p) => p.id)).toEqual(['thaw', 'soak', 'slow']);
  });
  it('reads times of day', () => {
    const slow: PrepItem = { id: 'slow', kind: 'slow_cooker', text: 'Start the slow cooker', when: 'hours_before', hours: 8, on: true };
    expect(byTime(slow, '18:00')).toBe('10:00');
    expect(byTime({ ...slow, hours: 6.5 }, '17:30')).toBe('11:00');
    expect(byTime({ ...slow, hours: 12 }, '11:00')).toBeNull();
    expect(['10:00', '12:30', '00:00', '19:30', '18:00:00'].map(clockWords)).toEqual(['10:00 am', '12:30 pm', '12:00 am', '7:30 pm', '6:00 pm']);
    expect(byTime(slow, dinnerClock('18:00:00'))).toBe('10:00');
  });
  it('reads the household’s dinner time safely (M7)', () => {
    expect(['18:00:00', '17:30', undefined, null, 'soon', '25:00', 1800].map(dinnerClock)).toEqual(['18:00', '17:30', '18:00', '18:00', '18:00', '18:00', '18:00']);
  });
  it('writes the line on the dinner’s sheet', () => {
    const soak: PrepItem = { id: 'soak', kind: 'soak', text: 'Soak the dried beans', when: 'night_before', hours: null, on: true };
    const slow: PrepItem = { id: 'slow', kind: 'slow_cooker', text: 'Start the slow cooker', when: 'hours_before', hours: 8, on: true };
    expect(aheadLine([soak, slow], '18:00')).toBe('soak the dried beans the night before · start the slow cooker by 10:00 am');
    expect(aheadLine([{ ...soak, on: false }], '18:00')).toBeNull();
    expect(aheadLine([slow], dinnerClock('18:00:00'))).toBe('start the slow cooker by 10:00 am');
  });
  it('says one hour, not one hours, when dinner is too early for a time of day', () => {
    const at = (hours: number): PrepItem => ({ id: 'm', kind: 'marinate', text: 'Marinate the tofu', when: 'hours_before', hours, on: true });
    expect(aheadLine([at(1)], '00:30')).toBe('marinate the tofu 1 hour before dinner');
    expect(aheadLine([at(2)], '00:30')).toBe('marinate the tofu 2 hours before dinner');
    expect(aheadLine([at(1.5)], '00:30')).toBe('marinate the tofu 1½ hours before dinner');
    expect([0.5, 1, 1.5, 2, 12].map(hoursWords)).toEqual(['½ hour', '1 hour', '1½ hours', '2 hours', '12 hours']);
  });
  it('cleans whatever is stored', () => {
    expect(cleanPrep('nope')).toEqual([]);
    expect(cleanPrep([
      { id: 'a', kind: 'soak', text: '  Soak  ', when: 'night_before', hours: 3, on: true },
      { id: 'a', kind: 'soak', text: 'dup', when: 'night_before', hours: null, on: true },
      { id: 'b', kind: 'other', text: 'x'.repeat(200), when: 'hours_before', hours: 30, on: false },
      { id: 'c', kind: 'magic', text: 'no', when: 'night_before', hours: null, on: true },
      { id: 'Bad!', kind: 'other', text: 'no', when: 'night_before', hours: null, on: true }, 7,
    ])).toEqual([
      { id: 'a', kind: 'soak', text: 'Soak', when: 'night_before', hours: null, on: true },
      { id: 'b', kind: 'other', text: 'x'.repeat(80), when: 'night_before', hours: null, on: false },
    ]);
    expect(cleanPrep(Array.from({ length: 12 }, (_, i) => ({ id: `i${i}`, kind: 'other', text: 't', when: 'night_before', hours: null, on: true })))).toHaveLength(8);
    expect(cleanDone(['soak', 'soak', 'Bad!', 3, 'u1a2b3c'])).toEqual(['soak', 'u1a2b3c']);
    expect(newPrepItem().id).toMatch(/^u[a-z0-9]{6}$/);
  });

  it.each([
    ['a thaw step with no protein to name makes nothing', { ...base, steps: ['Let it thaw.'], ingredients: [ing('frozen peas', 'frozen')] }, []],
    ['no need to thaw overnight is not an other step', { ...base, steps: ['Bake from frozen, no need to thaw overnight.'], ingredients: [ing('frozen fish sticks', 'fish')] }, []],
    ['frozen is left out of the step’s phrase', { ...base, steps: ['Thaw the frozen shrimp overnight.'], ingredients: [ing('shrimp', 'fish')] }, [['thaw', 'Move the shrimp from the freezer to the fridge', 'night_before', null]]],
    ['marinate ½ hour is cooking', { ...base, steps: ['Marinate the tofu ½ hour.'], ingredients: [ing('tofu', 'veg_protein')] }, []],
    ['marinate 1½ hrs, no phrase, no protein', { ...base, steps: ['Let it marinate for 1½ hrs.'] }, [['marinate', 'Start the marinade', 'hours_before', 1.5]]],
    ['marinate 2.2 hours rounds up to a half', { ...base, steps: ['Marinate the steak 2.2 hours.'], ingredients: [ing('flank steak', 'meat')] }, [['marinate', 'Marinate the steak', 'hours_before', 2.5]]],
    ['soak 6–8 hours takes the longer', { ...base, steps: ['Soak the chickpeas 6–8 hours.'] }, [['soak', 'Soak the chickpeas', 'night_before', null]]],
    ['slow cooker on high when there is no low', { ...base, name: 'Crock-Pot stew', steps: ['Cook on high for 1 hour.'] }, [['slow', 'Start the slow cooker', 'hours_before', 2]]],
    ['a long other step is cut at a word', { ...base, steps: ['Mix the brine with salt sugar peppercorns bay leaves garlic and lemon peel and chill the night before you plan to roast.'] }, [['other', 'Mix the brine with salt sugar peppercorns bay leaves garlic and lemon peel and…', 'night_before', null]]],
    // no-thaw guard: thaw and defrost wordings (Task 2 fix round 1)
    ['no need to defrost', { ...base, steps: ['Bake from the freezer, no need to defrost.'], ingredients: [ing('frozen chicken nuggets', 'meat')] }, []],
    ['do not defrost', { ...base, steps: ['Do not defrost. Bake 20 minutes.'], ingredients: [ing('frozen chicken nuggets', 'meat')] }, []],
    ['don’t defrost', { ...base, steps: ['Don’t defrost the nuggets. Bake 20 minutes.'], ingredients: [ing('frozen chicken nuggets', 'meat')] }, []],
    ['no thawing needed', { ...base, steps: ['Bake 20 minutes, no thawing needed.'], ingredients: [ing('frozen chicken nuggets', 'meat')] }, []],
    ['needn’t thaw', { ...base, steps: ['Bake 20 minutes; you needn’t thaw them.'], ingredients: [ing('frozen chicken nuggets', 'meat')] }, []],
    ['without defrosting', { ...base, steps: ['Bake without defrosting.'], ingredients: [ing('frozen chicken nuggets', 'meat')] }, []],
    ['thaw in the fridge overnight still makes a thaw step', { ...base, steps: ['Thaw the chicken overnight in the fridge.'], ingredients: [ing('chicken', 'meat')] }, [['thaw', 'Move the chicken from the freezer to the fridge', 'night_before', null]]],
    // marinate and soak: hours tied to the verb, not the cook time
    ['marinate 30 minutes then bake 1 hour', { ...base, steps: ['Marinate the chicken 30 minutes, then bake 1 hour.'], ingredients: [ing('chicken', 'meat')] }, []],
    ['marinate 3 hours then bake 1 hour', { ...base, steps: ['Marinate the chicken 3 hours, then bake 1 hour.'], ingredients: [ing('chicken', 'meat')] }, [['marinate', 'Marinate the chicken', 'hours_before', 3]]],
    ['a soaked bean in a cook step is not a soak', { ...base, steps: ['Drain the soaked beans and simmer 2 hours.'] }, []],
    ['marinated, with its own hours', { ...base, steps: ['Chicken is marinated for 4 hours before cooking.'], ingredients: [ing('chicken', 'meat')] }, [['marinate', 'Marinate the chicken', 'hours_before', 4]]],
  ])('findPrep, more: %s', (_n, input, want) => expect(findPrep(input).map(row)).toEqual(want));
});
