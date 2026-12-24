import { describe, expect, it } from 'vitest';
import { readFridge } from '@/lib/plan/fridge';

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
