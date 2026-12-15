import { describe, expect, it } from 'vitest';
import { COMMON_ALLERGENS, familyFor } from '@/lib/domain/families';
import {
  allergyCopy, allergyNames, findFlags, flagAmount, flagCopy, ingredientNames, mealFlags, namesLabel, personLabel,
} from '@/lib/domain/flags';
import type { Meal, Person } from '@/lib/domain/types';
import { familyOfFive } from '@/lib/fixtures/household';
import { soup } from '@/lib/fixtures/soup';
import { tacos } from '@/lib/fixtures/tacos';

const people: Person[] = familyOfFive.map((p) => {
  if (p.id === 'daughter-4') return { ...p, dislikes: ['mushrooms'], allergies: ['tree nuts'] };
  if (p.id === 'son') return { ...p, dislikes: ['cilantro'] };
  return p;
});
const d4 = people[4];
const son = people[2];
const grandma = { ...people[0], id: 'g', name: 'Grandma', allergies: ['sesame'] };
const more = [...people, grandma];

describe('flags', () => {
  it('labels people who share a name with their age', () => {
    expect(personLabel(d4, people)).toBe('Daughter (4)');
    expect(personLabel(son, people)).toBe('Son');
    expect(namesLabel([people[0], son], people)).toBe('Dad and Son');
    expect(namesLabel([people[0], son, d4], people)).toBe('Dad, Son and Daughter (4)');
  });
  it('a dislike reads as an offer', () => {
    const [f] = findFlags(['8 oz cremini mushrooms', '1 can white beans'], people);
    expect(f).toMatchObject({ kind: 'dislike', food: 'mushrooms', found: ['cremini mushrooms'], often: false });
    const c = flagCopy(f, people, '8 oz');
    expect(c.cardHead).toBeNull();
    expect(c.cardBody).toBe('Has cremini mushrooms. Daughter (4) won’t eat them.');
    expect(c.head).toBe('Daughter (4) won’t eat mushrooms');
    expect(c.body).toBe('This has 8 oz cremini mushrooms. Change it just for Daughter (4)?');
    expect(c.pronoun).toBe('them');
    expect(flagCopy(f, people).body).toBe('This has cremini mushrooms. Change it just for Daughter (4)?');
  });
  it('two people and a singular food', () => {
    const two = people.map((p) => (p.id === 'dad' ? { ...p, dislikes: ['cilantro'] } : p));
    const c = flagCopy(findFlags(['1 bunch cilantro'], two)[0], two, '1 bunch');
    expect(c.head).toBe('Dad and Son won’t eat cilantro');
    expect(c.body).toBe('This has 1 bunch cilantro. Change it just for them?');
    expect(c.pronoun).toBe('it');
  });
  it('an allergy reads as a warning and comes first', () => {
    const flags = findFlags(['8 oz cremini mushrooms', '1/4 cup sliced almonds'], people);
    expect(flags.map((f) => f.kind)).toEqual(['allergy', 'dislike']);
    const c = flagCopy(flags[0], people);
    expect(c.cardHead).toBe('Tree nut allergy: Daughter (4)');
    expect(c.cardBody).toBe('Lists almonds. Check labels.');
    expect(allergyCopy(flags, people)).toEqual({
      head: 'Tree nut allergy: Daughter (4)',
      body: 'This recipe lists almonds. Other ingredients can have nuts in them too, so check every label.',
    });
  });
  it('an "often has" food says so', () => {
    const c = flagCopy(findFlags(['1/2 cup pesto'], people)[0], people);
    expect(c.cardBody).toBe('Pesto often has tree nuts. Check labels.');
  });
  it('names each allergy with its people when several are hit (M13)', () => {
    expect(allergyCopy(findFlags(['sliced almonds', '2 tbsp tahini'], more), more)).toEqual({
      head: 'Tree nut allergy: Daughter (4) · Sesame allergy: Grandma',
      body: 'This recipe lists almonds and tahini. Other ingredients can have them too, so check every label.',
    });
    const dad = more.map((p) => (p.id === 'dad' ? { ...p, allergies: ['sesame'] } : p));
    expect(allergyCopy(findFlags(['sliced almonds', '2 tbsp tahini'], dad), dad)?.head)
      .toBe('Tree nut allergy: Daughter (4) · Sesame allergy: Dad, Grandma');
  });
  it('joins allergies typed as the same family into one', () => {
    const mix = people.map((p) => (p.id === 'dad' ? { ...p, allergies: ['almonds'] } : p));
    const flags = findFlags(['sliced almonds'], mix);
    expect(flags).toHaveLength(2);
    expect(allergyCopy(flags, mix)?.head).toBe('Tree nut allergy: Dad, Daughter (4)');
  });
  it('keeps the typed word for gluten and for foods that span families', () => {
    const who = people.map((p) => (p.id === 'son' ? { ...p, allergies: ['gluten'] } : p));
    const [f] = findFlags(['1 cup barley', '1 lb spaghetti'], who);
    expect(f.found).toEqual(['barley', 'spaghetti']);
    expect(flagCopy(f, who).cardHead).toBe('Gluten allergy: Son');
    expect(flagCopy(f, who).cardBody).toBe('Lists barley and spaghetti. Check labels.');
    expect(allergyCopy([f], who)?.body).toBe(
      'This recipe lists barley and spaghetti. Other ingredients can have gluten in them too, so check every label.');
  });
  it('peanut copy names peanuts, not nuts, and has/have agrees', () => {
    const who = people.map((p) => (p.id === 'son' ? { ...p, allergies: ['peanuts'] } : p));
    const [f] = findFlags(['1/2 cup chopped nuts'], who);
    expect(flagCopy(f, who).cardBody).toBe('Nuts often have peanuts. Check labels.');
    expect(allergyCopy([f], who)?.body).toBe(
      'This recipe lists nuts, which often have peanuts. Other ingredients can have peanuts in them too, so check every label.');
    const [g] = findFlags(['1 cup pesto'], people);
    expect(allergyCopy([g], people)?.body).toContain('which often has nuts');
  });
  it('one person listing a family and a member gets one flag', () => {
    const who = people.map((p) => (p.id === 'daughter-4' ? { ...p, allergies: ['tree nuts', 'almonds'] } : p));
    const flags = findFlags(['sliced almonds', 'chopped walnuts'], who);
    expect(flags).toHaveLength(1);
    expect(flags[0]).toMatchObject({ food: 'tree nuts', found: ['almonds', 'walnuts'], often: false });
    const sesame = who.map((p) => (p.id === 'son' ? { ...p, allergies: ['sesame'] } : p));
    expect(findFlags(['sliced almonds', 'tahini'], sesame)).toHaveLength(2);
  });
  it('says "often has" in the box too, alone and merged', () => {
    expect(allergyCopy(findFlags(['1/2 cup pesto'], people), people)?.body)
      .toBe('This recipe lists pesto, which often has nuts. Other ingredients can have nuts in them too, so check every label.');
    expect(allergyCopy(findFlags(['sliced almonds', '1 cup hummus'], more), more)?.body)
      .toBe('This recipe lists almonds and hummus (often has sesame). Other ingredients can have them too, so check every label.');
  });
  it('one typed allergy can cover several families', () => {
    const who = people.map((p) => (p.id === 'son' ? { ...p, allergies: ['eggs and dairy'] } : p));
    const flags = findFlags(['2 large eggs', '1 cup cheddar', '1 cup rice'], who).filter((f) => f.kind === 'allergy' && f.food === 'eggs and dairy');
    expect(flags).toHaveLength(1);
    expect(flags[0].found).toEqual(['eggs', 'cheddar']);
    expect(flagCopy(flags[0], who).cardHead).toBe('Eggs and dairy allergy: Son');
  });
  it('a typed word with no family keeps the typed word', () => {
    const who = people.map((p) => (p.id === 'son' ? { ...p, allergies: ['lychee'] } : p));
    const flags = findFlags(['2 lychees'], who);
    expect(flagCopy(flags[0], who).cardHead).toBe('Lychee allergy: Son');
    expect(allergyCopy(flags, who)?.body)
      .toBe('This recipe lists lychees. Other ingredients can have lychee in them too, so check every label.');
  });
  it('never says safe, always says to check labels, and says nothing when nothing matches', () => {
    expect(findFlags(['1 butternut squash', 'salt'], people)).toEqual([]);
    expect(allergyCopy([], people)).toBeNull();
    const banned = /\bsafe\b|\bsafely\b|nut-free|allergen-free|allergy-free|\bfree of\b|no allergens|\bok\b|\bokay\b|OK for/i;
    for (const a of COMMON_ALLERGENS) {
      const fam = familyFor(a)!;
      const who = people.map((p) => ({ ...p, allergies: p.id === 'son' ? [a] : [] }));
      for (const line of [fam.members[0], ...fam.often.slice(0, 1)]) {
        const flags = findFlags([line], who);
        expect(flags.length).toBeGreaterThan(0);
        const text = JSON.stringify([flags.map((f) => flagCopy(f, who)), allergyCopy(flags, who)]);
        expect(text).not.toMatch(banned);
        expect(flagCopy(flags[0], who).cardBody).toMatch(/Check labels\.$/);
        expect(allergyCopy(flags, who)!.body).toMatch(/check every label\.$/);
      }
    }
    // every allergy at once, and a dislike
    const all = people.map((p) => ({ ...p, allergies: p.id === 'son' ? [...COMMON_ALLERGENS] : [] }));
    const lines = ['almonds', 'pesto', 'peanuts', 'milk', 'eggs', 'flour', 'tofu', 'salmon', 'shrimp', 'tahini', 'cilantro'];
    const flags = findFlags(lines, all);
    const text = JSON.stringify([flags.map((f) => flagCopy(f, all, '1 cup')), allergyCopy(flags, all)]);
    expect(text).not.toMatch(banned);
    expect(allergyCopy(flags, all)!.body).toMatch(/check every label\.$/);
  });
  it('a food on both lists is only an allergy', () => {
    const both = people.map((p) => (p.id === 'daughter-4' ? { ...p, dislikes: ['almonds'], allergies: ['tree nuts'] } : p));
    expect(findFlags(['sliced almonds'], both).map((f) => f.kind)).toEqual(['allergy']);
  });
  it('an allergy to one member covers the family; a dislike of one member does not', () => {
    const p2 = people.map((p) => (p.id === 'daughter-4' ? { ...p, dislikes: ['cremini'], allergies: ['almonds'] } : p));
    const flags = findFlags(['chopped walnuts', 'shiitake'], p2);
    expect(flags.map((f) => [f.kind, f.food])).toEqual([['allergy', 'almonds']]);
    expect(flagCopy(flags[0], p2).cardHead).toBe('Tree nut allergy: Daughter (4)');
  });
  it('reads people saved before allergies existed', () => {
    const old = people.map((p) => ({ id: p.id, name: p.name, age: p.age, diet: p.diet, appetite: p.appetite, dislikes: [] }));
    expect(findFlags(['sliced almonds'], old)).toEqual([]);
  });
  it('finds the recipe’s own amount', () => {
    expect(flagAmount(soup, findFlags(ingredientNames(soup), people)[0])).toBe('8 oz');
    const onion = people.map((p) => (p.id === 'son' ? { ...p, dislikes: ['onion'] } : p));
    expect(flagAmount(soup, findFlags(ingredientNames(soup), onion).find((f) => f.food === 'onion')!)).toBe('1');
    expect(flagAmount(tacos, findFlags(['sliced almonds'], people)[0])).toBe('');
  });
  it('lists ingredient names, with the vegetarian swap and structured names', () => {
    expect(ingredientNames({ ...soup, vegSwap: { canonical: 'tofu', amountPerServing: 1, unit: 'oz', role: 'veg_protein' } }))
      .toEqual(['cremini mushrooms', 'white beans', 'yellow onion', 'tofu']);
    expect(ingredientNames({ ingredients: ['1 cup a'], structured: [{ canonical: 'a' }] })).toEqual(['a']);
    expect(ingredientNames({ ingredients: ['1 cup a'], structured: null })).toEqual(['1 cup a']);
    expect(ingredientNames({ ingredients: ['1 cup a'], structured: [] })).toEqual(['1 cup a']);
  });
  it('when two allergies merge, keeps the food that covers more families', () => {
    const both = people.map((p) => (p.id === 'son' ? { ...p, allergies: ['milk', 'eggs and dairy'] } : p));
    const flags = findFlags(['eggs', 'sharp cheddar'], both);
    expect(flags).toHaveLength(1);
    expect(flagCopy(flags[0], both).cardHead).toBe('Eggs and dairy allergy: Son');
    const flipped = people.map((p) => (p.id === 'son' ? { ...p, allergies: ['eggs and dairy', 'milk'] } : p));
    expect(flagCopy(findFlags(['eggs', 'sharp cheddar'], flipped)[0], flipped).cardHead).toBe('Eggs and dairy allergy: Son');
  });

  it('0.8.1: a child\'s "nuts" allergy flags a peanut dinner and names nuts', () => {
    const kid = people.map((p) => (p.id === 'son' ? { ...p, allergies: ['nuts'] } : p));
    const flags = findFlags(['8 oz rice noodles', '1/3 cup peanut butter', '1/4 cup peanuts'], kid);
    expect(flags).toHaveLength(1);
    expect(flags[0]).toMatchObject({ kind: 'allergy', food: 'nuts', often: false, found: ['peanut', 'peanuts'] });
    const box = allergyCopy(flags, kid);
    expect(box?.head).toBe('Nuts allergy: Son');
    expect(box?.body).toContain('Other ingredients can have nuts in them too');
    expect(box?.body).not.toMatch(/\bsafe\b|free of/i);
  });

  // 0.8.1 fix round 1: a head names every allergen the person typed, in family wording.
  const headFor = (allergies: string[], lines: string[]): string | undefined => {
    const who = people.map((p) => ({ ...p, allergies: p.id === 'son' ? allergies : [] }));
    return allergyCopy(findFlags(lines, who), who)?.head;
  };
  it.each([
    [['nuts', 'peanuts'], ['2 tbsp peanut butter'], 'Nuts and peanuts allergy: Son'],
    [['peanuts', 'nuts'], ['2 tbsp peanut butter'], 'Nuts and peanuts allergy: Son'],
    [['chickpeas', 'beans'], ['1/2 cup hummus'], 'Beans and chickpeas allergy: Son'],
    [['legumes', 'peanuts'], ['1 cup peanuts'], 'Legumes and peanuts allergy: Son'],
    [['beans', 'chickpeas'], ['1/2 cup hummus'], 'Beans and chickpeas allergy: Son'],
  ])('0.8.1 round 1: %j on one person names both in the head', (allergies, lines, head) => {
    expect(headFor(allergies, lines)).toBe(head);
  });
  it.each([
    [['nuts'], ['2 tbsp peanut butter'], 'Nuts allergy: Son'],
    [['Nut-free'], ['2 tbsp peanut butter'], 'Nuts allergy: Son'],
    [['Nuts!'], ['chopped walnuts'], 'Nuts allergy: Son'],
    [['beans'], ['1 can black beans'], 'Beans allergy: Son'],
    [['legumes'], ['1 can chickpeas'], 'Legumes allergy: Son'],
    [['gluten free dairy free'], ['1 cup milk'], 'Gluten and dairy allergy: Son'],
    [['eggs and dairy'], ['2 eggs'], 'Eggs and dairy allergy: Son'],
    [['peanuts'], ['2 tbsp peanut butter'], 'Peanut allergy: Son'],
    [['tree nuts', 'almonds'], ['chopped walnuts'], 'Tree nut allergy: Son'],
    [['chick peas'], ['4 falafel'], 'Chickpea allergy: Son'],
  ])('0.8.1 round 1: %j reads in family wording', (allergies, lines, head) => {
    expect(headFor(allergies, lines)).toBe(head);
  });
  it('0.8.1 round 1: the merged words carry into the body and the card', () => {
    const who = people.map((p) => (p.id === 'son' ? { ...p, allergies: ['nuts', 'peanuts'] } : p));
    const flags = findFlags(['pad thai'], who);
    expect(flags).toHaveLength(1);
    expect(allergyCopy(flags, who)?.body).toContain('which often has nuts and peanuts');
    expect(flagCopy(flags[0], who).cardBody).toBe('Pad thai often has nuts and peanuts. Check labels.');
  });

  // 0.8.2: every typed allergy is named; a dinner's name is checked too.
  it.each([
    [['peanuts, kiwi'], ['2 kiwis'], 'Peanuts and kiwi allergy: Son'],
    [['peanuts, kiwi'], ['1 cup peanuts'], 'Peanuts and kiwi allergy: Son'],
    [['garlic and onions'], ['1 yellow onion'], 'Garlic and onions allergy: Son'],
    [['celiac'], ['1 lb spaghetti'], 'Gluten allergy: Son'],
    [['crustaceans'], ['1 lb shrimp'], 'Shellfish allergy: Son'],
    [['corn'], ['2 tbsp cornstarch'], 'Corn allergy: Son'],
    [['salt and pepper'], ['1 red bell pepper'], 'Salt and peppers allergy: Son'],
    [['peanuts, salt and pepper'], ['1 red bell pepper'], 'Peanuts, salt and peppers allergy: Son'],
    [['kiwi, beans'], ['1/2 cup hummus'], 'Kiwi and beans allergy: Son'],
    [['mac and cheese'], ['1 cup whole milk'], 'Mac and cheese allergy: Son'],
  ])('0.8.2: %j reads %j as %s', (allergies, lines, head) => {
    expect(headFor(allergies, lines)).toBe(head);
  });
  it('0.8.2: the body names every typed allergy too', () => {
    const who = people.map((p) => (p.id === 'son' ? { ...p, allergies: ['peanuts, kiwi'] } : p));
    expect(allergyCopy(findFlags(['1 kiwi'], who), who)?.body)
      .toBe('This recipe lists kiwi. Other ingredients can have peanuts and kiwi in them too, so check every label.');
  });
  it('0.8.2: a dinner’s name is checked for allergies, never for won’t-eat', () => {
    const who = people.map((p) => (p.id === 'son' ? { ...p, allergies: ['peanuts'], dislikes: ['mushrooms'] } : p));
    const satay: Meal = {
      ...tacos, name: 'Peanut satay noodles', vegSwap: null,
      ingredients: [
        { canonical: 'rice noodles', amount: 8, unit: 'oz', role: 'pantry' },
        { canonical: 'chicken breast', amount: 1, unit: 'lb', role: 'meat' },
        { canonical: 'bottled sauce', amount: 0.5, unit: 'cup', role: 'pantry' },
      ],
    };
    expect(mealFlags(satay, who).map((f) => [f.kind, f.food])).toEqual([['allergy', 'peanuts']]);
    expect(mealFlags({ ...satay, name: 'Mushroom noodles' }, who)).toEqual([]);
    const milkKid = people.map((p) => (p.id === 'son' ? { ...p, allergies: ['milk'] } : p));
    expect(mealFlags({ ...satay, name: 'Friday pizza' }, milkKid)[0]).toMatchObject({ kind: 'allergy', often: true });
    expect(allergyNames({ ...tacos, name: 'Chicken tacos' })).toContain('Chicken tacos');
  });
});
