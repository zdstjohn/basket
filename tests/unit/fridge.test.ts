import { describe, expect, it } from 'vitest';
import { addSeen, mergeSeen, readFridge, renameSeen } from '@/lib/plan/fridge';
import { askLine, foundTitle, tooMany, confirmLabel } from '@/lib/plan/fridge-words';

const f = (name: string, sure = true, couldBe: string[] = []) => ({ name, sure, couldBe });

describe('readFridge', () => {
  it('cleans names as typed foods are, and keeps the order given', () => {
    expect(readFridge([f('  Baby   Spinach '), f('Eggs')]).foods.map((x) => x.food)).toEqual(['baby spinach', 'eggs']);
  });

  it('keeps each food once, and drops an unsure one that is already sure', () => {
    const r = readFridge([f('pepper', false), f('Peppers'), f('pepper')]);
    expect(r.foods.map((x) => x.food)).toEqual(['peppers']);
    expect(r.unsure).toEqual([]);
  });

  it('never puts an unsure food among the sure ones', () => {
    const r = readFridge([f('avocado', false, ['onion']), f('milk')]);
    expect(r.foods).toEqual([{ food: 'milk', couldBe: [] }]);
    expect(r.unsure).toEqual([{ food: 'avocado', couldBe: ['onion'] }]);
  });

  it('drops names with no words, and names too long to save', () => {
    expect(readFridge([f(''), f('2%'), f('x'.repeat(41))]).foods).toEqual([]);
  });

  it('holds at most 12 foods and 3 to ask about', () => {
    const names = ['spinach', 'eggs', 'milk', 'feta', 'limes', 'kale', 'carrots', 'tofu', 'chicken', 'celery', 'leeks', 'pears', 'plums', 'beets'];
    const r = readFridge([...names.map((n) => f(n)), ...['corn', 'okra', 'dill', 'mint'].map((n) => f(n, false))]);
    expect(r.foods).toHaveLength(12);
    expect(r.unsure.map((x) => x.food)).toEqual(['corn', 'okra', 'dill']);
  });

  it('offers at most 3 other names, none of them the food itself or a repeat', () => {
    const r = readFridge([f('kale', true, ['Kale', 'chard', 'chard', 'spinach', 'arugula', 'romaine'])]);
    expect(r.foods[0].couldBe).toEqual(['chard', 'spinach', 'arugula']);
  });
});

describe('checking the foods', () => {
  const s = (food: string, couldBe: string[] = []) => ({ food, couldBe });

  it('a second photo adds only what is new, and leaves out what the week has', () => {
    const r = mergeSeen({ foods: [s('milk')], unsure: [s('onion')] }, { foods: [s('milk'), s('onions'), s('egg')], unsure: [s('dill')] }, ['eggs']);
    expect(r.foods.map((x) => x.food)).toEqual(['milk', 'onions']);
    expect(r.unsure.map((x) => x.food)).toEqual(['dill']);
  });

  it('an unsure food of a second photo is not asked about when it is there already', () => {
    const r = mergeSeen({ foods: [s('milk')], unsure: [s('dill')] }, { foods: [], unsure: [s('milk'), s('dill'), s('corn')] }, []);
    expect(r.unsure.map((x) => x.food)).toEqual(['dill', 'corn']);
  });

  it('renames a food in its place, and offers its old name back', () => {
    expect(renameSeen([s('kale', ['chard', 'spinach']), s('milk')], 'kale', 'chard')).toEqual([s('chard', ['kale', 'spinach']), s('milk')]);
  });

  it('two foods renamed to the same one become one', () => {
    expect(renameSeen([s('kale'), s('spinach')], 'kale', 'Spinach')).toEqual([s('spinach')]);
  });

  it('adds a food once', () => {
    expect(addSeen([s('egg')], ['eggs', 'feta', 'feta']).map((x) => x.food)).toEqual(['egg', 'feta']);
  });
});

describe('the words', () => {
  it('asks with one, two or three names', () => {
    expect(askLine(['yogurt'])).toBe('Yogurt?');
    expect(askLine(['peppers', 'tomatoes'])).toBe('Peppers or tomatoes?');
    expect(askLine(['kale', 'chard', 'spinach'])).toBe('Kale, chard or spinach?');
  });
  it('counts one and many', () => {
    expect([foundTitle(1), foundTitle(9), confirmLabel(1), confirmLabel(9)]).toEqual(['We found 1 food', 'We found 9 foods', 'Use this food', 'Use these 9 foods']);
    expect(tooMany(2, 7)).toBe('There’s room for 7 foods. Take 2 off to go on.');
  });
});
