import { describe, expect, it, vi } from 'vitest';
import {
  cookFactor,
  cookLines,
  cookLinesWith,
  kitchenQty,
  notesFor,
  scaleLine,
  stepLines,
  usedInSeveralSteps,
  type CookLine,
} from '@/lib/cook/lines';
import { scaleMeal } from '@/lib/domain/scaling';
import { quantityOrCount } from '@/lib/domain/units';
import { quantityParts } from '@/lib/text/typography';
import { soup } from '@/lib/fixtures/soup';
import { tacos } from '@/lib/fixtures/tacos';
import { familyOfFive } from '@/lib/fixtures/household';
import type { Meal, Quantity, Role } from '@/lib/domain/types';

// The live scaleMeal, unless a test asks it to lose its last line (to see the cook list fall back to its amounts).
const ctl = vi.hoisted(() => ({ dropLast: false }));
vi.mock('@/lib/domain/scaling', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/domain/scaling')>();
  return {
    ...real,
    scaleMeal: (...args: Parameters<typeof real.scaleMeal>) => {
      const lines = real.scaleMeal(...args);
      return ctl.dropLast ? lines.slice(0, -1) : lines;
    },
  };
});

const show = (q: Quantity): string => {
  const p = quantityParts(kitchenQty(q));
  return p.lead + (p.built ?? '') + p.rest;
};
const at = (steps: string[], index: number) => ({ steps, index });

describe('cookFactor', () => {
  it.each([[3.8, 4, 1], [4.4, 4, 1], [3.6, 4, 1], [3.5, 4, 0.875], [3.8, 8, 0.475], [7.6, 4, 1.9], [3.8, 0, 1]])(
    'cookFactor(%s, %s) = %s', (t, b, want) => expect(cookFactor(t, b)).toBeCloseTo(want, 5));
});

describe('kitchenQty', () => {
  it.each([
    [0.737, 'lb', '12 oz'], [3.3, 'oz', '3½ oz'], [1.6, 'lb', '1½ lb'], [1.9, 'cup', '2 cups'], [0.3, 'cup', '⅓ cup'],
    [3.8, 'cup', '3¾ cups'], [2.66, 'tbsp', '2½ tbsp'], [1.4, 'tsp', '1½ tsp'], [0.1, 'tsp', '1/8 tsp'],
    [0.263, 'can', '¼ can'], [1.9, 'each', '2'], [2.2, 'clove', '2 cloves'], [0.7, 'each', '¾'],
  ] as const)('kitchenQty(%s %s) shows %s', (a, u, want) => expect(show(quantityOrCount(a, u))).toBe(want));
  it('leaves "to taste" alone', () =>
    expect(kitchenQty(quantityOrCount(1, 'to taste'))).toEqual(quantityOrCount(1, 'to taste')));
  it('leaves a zero or broken amount alone', () => {
    expect(kitchenQty(quantityOrCount(0, 'cup'))).toEqual(quantityOrCount(0, 'cup'));
    expect(kitchenQty(quantityOrCount(Number.NaN, 'oz')).amount).toBeNaN();
  });
});

const zucchini = { canonical: 'zucchini', amountPerServing: 0.25, unit: 'each', role: 'produce' as const };
const tofu = { canonical: 'firm tofu', amountPerServing: 0.25, unit: 'lb', role: 'veg_protein' as const };

describe('cookLines', () => {
  it('leaves a recipe that is about our size as written, and cuts the meat to who eats it', () => {
    const lines = cookLines(tacos, familyOfFive, null); // base 4, family 3.8 → factor 1
    expect(lines.map((l) => l.kind)).toEqual(['recipe', 'recipe', 'recipe', 'veg_swap']);
    expect(lines[0].qty.amount).toBeCloseTo(453.59237 * (2.8 / 3.8), 3);
    expect(lines[0]).toMatchObject({ forWhom: '4 of you', asWritten: false });
    expect(lines[1]).toMatchObject({ asWritten: true });
    expect(lines[1].qty.amount).toBe(12);
    expect(lines[3]).toMatchObject({ canonical: 'black beans', forWhom: 'Mom', asWritten: false });
    expect(lines[3].qty.amount).toBeCloseTo(0.25 * 4 * (1 / 3.8), 5);
  });

  it('never drifts from the shopping list, and never falls back on a fixture', () => {
    const leaveOut: Meal = { ...soup, personChanges: [{ personId: 'daughter-4', food: 'mushrooms', action: 'leave_out' }] };
    const sonSwap: Meal = { ...soup, personChanges: [{ personId: 'son', food: 'mushrooms', action: 'swap', swap: zucchini }] };
    const tofuSwap: Meal = { ...tacos, personChanges: [{ personId: 'mom', food: 'black beans', action: 'swap', swap: tofu }] };
    const cases: { name: string; m: Meal; o: number | null; check?: (lines: CookLine[]) => void }[] = [
      { name: 'tacos', m: tacos, o: null },
      { name: 'soup', m: soup, o: null, check: (ls) => expect(ls.every((l) => l.kind === 'recipe' && l.forWhom === null && l.asWritten)).toBe(true) },
      {
        name: 'soup, Daughter (4) leaves out mushrooms', m: leaveOut, o: null,
        check: (ls) => expect(ls.find((l) => l.canonical === 'cremini mushrooms')).toMatchObject({ forWhom: '4 of you', asWritten: false }),
      },
      {
        name: 'soup, Son swaps mushrooms for zucchini', m: sonSwap, o: null,
        check: (ls) => expect(ls[ls.length - 1]).toMatchObject({ canonical: 'zucchini', kind: 'person_swap', forWhom: 'Son', replaces: 'mushrooms', asWritten: false }),
      },
      { name: 'tacos at 7.6', m: tacos, o: 7.6, check: (ls) => expect(ls.some((l) => l.asWritten)).toBe(false) },
      { name: 'tacos made for 8', m: { ...tacos, baseServings: 8 }, o: null },
      {
        name: 'tacos, Mom swaps the black beans for tofu', m: tofuSwap, o: null,
        check: (ls) => {
          expect(ls.find((l) => l.kind === 'person_swap')).toMatchObject({ canonical: 'firm tofu', forWhom: 'Mom', replaces: 'black beans' });
          expect(ls.some((l) => l.kind === 'veg_swap')).toBe(false);
        },
      },
    ];
    for (const { name, m, o, check } of cases) {
      const s = m.baseServings * cookFactor(o ?? 3.8, m.baseServings);
      const r = cookLinesWith(m, familyOfFive, o);
      expect(r.fellBack, name).toBe(false);
      expect(r.lines.map((l) => [l.canonical, l.qty]), name).toEqual(scaleMeal(m, familyOfFive, s).map((l) => [l.canonical, l.qty]));
      expect(r.lines.map((l) => l.role), name).toEqual(scaleMeal(m, familyOfFive, s).map((l) => l.role));
      check?.(r.lines);
    }
  });

  it('drops a change for someone who has left the household', () => {
    const m: Meal = { ...soup, personChanges: [{ personId: 'gone', food: 'mushrooms', action: 'leave_out' }] };
    expect(cookLines(m, familyOfFive, null)).toEqual(cookLines(soup, familyOfFive, null));
  });

  it('keeps the recipe line’s note', () => {
    const m: Meal = { ...soup, ingredients: soup.ingredients.map((i, n) => (n === 2 ? { ...i, note: 'diced' } : i)) };
    expect(cookLines(m, familyOfFive, null)[2].note).toBe('diced');
  });

  it('keeps the amounts and drops the labels when the walk disagrees with the shopping list', () => {
    ctl.dropLast = true;
    try {
      const r = cookLinesWith(tacos, familyOfFive, null);
      expect(r.fellBack).toBe(true);
      expect(r.lines.map((l) => [l.canonical, l.qty])).toEqual(scaleMeal(tacos, familyOfFive, 4).map((l) => [l.canonical, l.qty]));
      expect(r.lines.every((l) => l.kind === 'recipe' && l.forWhom === null && l.replaces === null && !l.asWritten)).toBe(true);
    } finally {
      ctl.dropLast = false;
    }
  });
});

const L = (canonical: string, role: Role = 'pantry', kind: CookLine['kind'] = 'recipe'): CookLine =>
  ({ canonical, qty: quantityOrCount(1, 'each'), role, kind, forWhom: null, replaces: null, asWritten: true });

describe('stepLines', () => {
  it.each([
    ['Add the chicken and brown it.', [L('boneless chicken thighs', 'meat'), L('chicken broth')], ['boneless chicken thighs']],
    ['Pour in the broth.', [L('boneless chicken thighs', 'meat'), L('chicken broth')], ['chicken broth']],
    ['Stir in the beans.', [L('white beans'), L('black beans')], ['white beans', 'black beans']],
    ['Heat the oil in a pot.', [L('olive oil'), L('yellow onion')], ['olive oil']],
    ['Add the onions and carrots.', [L('yellow onion'), L('carrots')], ['yellow onion', 'carrots']],
    ['Season with pepper.', [L('red bell pepper'), L('black pepper')], ['red bell pepper', 'black pepper']],
    ['Season to taste and serve.', [L('salt'), L('olive oil')], []],
    ['Fold in the baby spinach leaves.', [L('baby spinach')], ['baby spinach']],
    ['Brown the meat.', [L('ground beef', 'meat'), L('yellow onion')], ['ground beef']],
    ['Add the fish.', [L('cod', 'fish'), L('lemon')], ['cod']],
    ['Sear the sausage.', [L('italian sausage', 'meat')], ['italian sausage']],
    ['Grill the steak.', [L('flank steak', 'meat')], ['flank steak']],
    ['Brown the chicken.', [L('chicken thighs', 'meat'), L('black beans', 'veg_protein', 'veg_swap')], ['chicken thighs', 'black beans']],
  ] as const)('stepLines: %s', (step, lines, want) =>
    expect(stepLines(step, [...lines]).map((l) => l.canonical)).toEqual(want));

  it('brings a person’s swap to the step that names the food it replaces', () => {
    const swap = { ...L('zucchini', 'produce', 'person_swap'), replaces: 'mushrooms' };
    const lines = [L('cremini mushrooms', 'produce'), L('yellow onion', 'produce'), swap];
    expect(stepLines('Add the mushrooms.', lines).map((l) => l.canonical)).toEqual(['cremini mushrooms', 'zucchini']);
    expect(stepLines('Add the onion.', lines).map((l) => l.canonical)).toEqual(['yellow onion']);
  });

  describe('a person’s own swap, given every step', () => {
    const tofuSwap: Meal = { ...tacos, personChanges: [{ personId: 'mom', food: 'black beans', action: 'swap', swap: tofu }] };
    const tofuLines = cookLines(tofuSwap, familyOfFive, null);
    const sonSwap: Meal = { ...soup, personChanges: [{ personId: 'son', food: 'mushrooms', action: 'swap', swap: zucchini }] };
    const sonLines = cookLines(sonSwap, familyOfFive, null);
    it.each([
      ['on the step that names the food it replaces', tofuLines, ['Rinse the black beans.', 'Cook the chicken.', 'Warm the tortillas.'], [['firm tofu'], ['boneless chicken thighs'], ['corn tortillas']]],
      ['on the steps that name the meat when no step names that food', tofuLines, ['Cook the chicken.', 'Warm the tortillas.', 'Add the chicken back.'], [['boneless chicken thighs', 'firm tofu'], ['corn tortillas'], ['boneless chicken thighs', 'firm tofu']]],
      ['on step 1 when no step names that food or the meat', tofuLines, ['Warm the tortillas.', 'Fill and serve.'], [['corn tortillas', 'firm tofu'], []]],
      ['on the steps that name the food, by the recipe line’s own word', sonLines, ['Slice the cremini.', 'Add the beans.'], [['cremini mushrooms', 'zucchini'], ['white beans']]],
      ['on step 1 of a meatless dinner when no step names that food', sonLines, ['Dice the onion.', 'Add the beans.'], [['yellow onion', 'zucchini'], ['white beans']]],
    ] as const)('stepLines puts it %s', (_name, lines, steps, want) =>
      expect(steps.map((s, index) => stepLines(s, lines, { steps: [...steps], index }).map((l) => l.canonical))).toEqual(want));
  });

  it('says when a food is used in several steps', () =>
    expect([...usedInSeveralSteps(['Add half the broth.', 'Add the rest of the broth.', 'Add the thyme.'], [L('vegetable broth'), L('dried thyme')])]).toEqual(['vegetable broth']));
});

describe('notesFor', () => {
  it('calls out Mom’s swap on the step that names the meat, in the step’s own word', () => {
    const lines = cookLines(tacos, familyOfFive, null);
    const steps = ['Cook the chicken in a skillet over medium heat.', 'Warm the tortillas and fill them.'];
    const [note] = notesFor(at(steps, 0), tacos, familyOfFive, lines);
    expect(note).toMatchObject({ tone: 'swap', who: 'Mom', instead: 'chicken' });
    expect(show((note as { line: CookLine }).line.qty)).toBe('¼ can');
    expect(notesFor(at(steps, 1), tacos, familyOfFive, lines)).toEqual([]);
    expect(notesFor(null, tacos, familyOfFive, lines)[0]).toMatchObject({ tone: 'swap', instead: 'chicken thighs' });
    expect(notesFor(at(['Brown the meat.'], 0), tacos, familyOfFive, lines)[0]).toMatchObject({ instead: 'meat' });
    expect(notesFor(at(['Add the Chickens.'], 0), tacos, familyOfFive, lines)[0]).toMatchObject({ instead: 'chickens' });
  });

  it('puts the swap on step 1 when no step names the meat', () => {
    const lines = cookLines(tacos, familyOfFive, null);
    const steps = ['Warm the tortillas.', 'Fill and serve.'];
    expect(notesFor(at(steps, 0), tacos, familyOfFive, lines)[0]).toMatchObject({ tone: 'swap', who: 'Mom', instead: 'chicken thighs' });
    expect(notesFor(at(steps, 1), tacos, familyOfFive, lines)).toEqual([]);
  });

  it('still names Mom’s swap when the labels fell back', () => {
    const labelled = cookLines(tacos, familyOfFive, null);
    const bare: CookLine[] = labelled.map((l) => ({ ...l, kind: 'recipe', forWhom: null, replaces: null, asWritten: false }));
    const steps = ['Cook the chicken in a skillet over medium heat.', 'Warm the tortillas and fill them.'];
    const [note] = notesFor(at(steps, 0), tacos, familyOfFive, bare);
    expect(note).toMatchObject({ tone: 'swap', who: 'Mom', instead: 'chicken' });
    expect((note as { line: CookLine }).line).toMatchObject({ canonical: 'black beans', qty: labelled[3].qty });
    expect(notesFor(null, tacos, familyOfFive, bare)[0]).toMatchObject({ tone: 'swap', who: 'Mom', instead: 'chicken thighs' });
  });

  it('says when a meat skipper has no swap', () => {
    const m = { ...tacos, vegSwap: null };
    expect(notesFor(null, m, familyOfFive, cookLines(m, familyOfFive, null))).toEqual([{ tone: 'change', who: 'Mom', text: 'no swap yet' }]);
  });

  it('says on step 1 when a meat skipper has no swap and no step names the meat', () => {
    const m = { ...tacos, vegSwap: null };
    const lines = cookLines(m, familyOfFive, null);
    const steps = ['Warm the tortillas.', 'Fill and serve.'];
    expect(notesFor(at(steps, 0), m, familyOfFive, lines)).toEqual([{ tone: 'change', who: 'Mom', text: 'no swap yet' }]);
    expect(notesFor(at(steps, 1), m, familyOfFive, lines)).toEqual([]);
  });

  describe('Mom’s own swap in place of the vegetarian swap', () => {
    const m: Meal = { ...tacos, personChanges: [{ personId: 'mom', food: 'black beans', action: 'swap', swap: tofu }] };
    const lines = cookLines(m, familyOfFive, null);
    const tofuLine = lines.find((l) => l.kind === 'person_swap');
    it.each([
      ['on the step that names the meat', ['Cook the chicken in a skillet.', 'Warm the tortillas.'],
        [[{ tone: 'swap', who: 'Mom', line: tofuLine, instead: 'chicken' }], []]],
      ['on step 1 when no step names the meat', ['Warm the tortillas.', 'Fill and serve.'],
        [[{ tone: 'swap', who: 'Mom', line: tofuLine, instead: 'chicken thighs' }], []]],
      ['on the step that names the food it replaces', ['Rinse the black beans.', 'Cook the chicken.'],
        [[{ tone: 'change', who: 'Mom', text: 'firm tofu instead of black beans' }], []]],
    ] as const)('shows %s', (_name, steps, want) =>
      expect(steps.map((_, i) => notesFor(at([...steps], i), m, familyOfFive, lines))).toEqual(want));

    it('still names her swap when the labels fell back', () => {
      const bare: CookLine[] = lines.map((l) => ({ ...l, kind: 'recipe', forWhom: null, replaces: null, asWritten: false }));
      const [note] = notesFor(at(['Cook the chicken.'], 0), m, familyOfFive, bare);
      expect(note).toMatchObject({ tone: 'swap', who: 'Mom', instead: 'chicken', line: { canonical: 'firm tofu', qty: tofuLine?.qty } });
    });
  });

  it('puts a person’s swap on step 1 of a meatless dinner when no step names the food', () => {
    const m: Meal = { ...soup, personChanges: [{ personId: 'son', food: 'mushrooms', action: 'swap', swap: zucchini }] };
    const lines = cookLines(m, familyOfFive, null);
    const note = { tone: 'change', who: 'Son', text: 'zucchini instead of mushrooms' };
    expect(notesFor(at(['Dice the onion.', 'Add the beans.'], 0), m, familyOfFive, lines)).toEqual([note]);
    expect(notesFor(at(['Dice the onion.', 'Add the beans.'], 1), m, familyOfFive, lines)).toEqual([]);
    expect(notesFor(at(['Dice the onion.', 'Add the mushrooms.'], 0), m, familyOfFive, lines)).toEqual([]);
    expect(notesFor(at(['Dice the onion.', 'Add the mushrooms.'], 1), m, familyOfFive, lines)).toEqual([note]);
  });

  it('repeats a person’s change on the steps that name the food', () => {
    const m = { ...soup, personChanges: [{ personId: 'daughter-4', food: 'mushrooms', action: 'leave_out' as const }] };
    const lines = cookLines(m, familyOfFive, null);
    const steps = ['Add the mushrooms and garlic.', 'Stir in the beans.'];
    expect(notesFor(at(steps, 0), m, familyOfFive, lines)).toEqual([{ tone: 'change', who: 'Daughter (4)', text: 'no mushrooms' }]);
    expect(notesFor(at(steps, 1), m, familyOfFive, lines)).toEqual([]);
    expect(notesFor(null, m, familyOfFive, lines)).toHaveLength(1);
  });
});

describe('scaleLine', () => {
  it('explains the scaling in one line, or not at all', () => {
    expect(scaleLine(soup, familyOfFive, null)).toBeNull();
    expect(scaleLine({ ...tacos, baseServings: 8 }, familyOfFive, null)).toBe('The recipe makes 8 servings. This list is cut to your 3.8, so go by it and not by numbers in the step.');
    expect(scaleLine(tacos, familyOfFive, 7.6)).toBe('The recipe makes 4 servings. This list is raised to your 7.6, so go by it and not by numbers in the step.');
  });
});
