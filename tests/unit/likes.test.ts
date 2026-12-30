import { describe, expect, it } from 'vitest';
import { addLikes, isLeftOut, isOf, picked } from '@/lib/domain/likes';

describe('addLikes', () => {
  it('adds each once, whatever its case or number', () => {
    expect(addLikes(['tacos'], ['Taco', ' Soup ', 'soups', ''], 3)).toEqual({ list: ['tacos', 'soup'], left: [], problem: null });
  });
  it('stops when full and gives back the rest', () => {
    expect(addLikes(['a food', 'b food'], ['soup', 'ramen', 'pho'], 3)).toEqual({ list: ['a food', 'b food', 'soup'], left: ['ramen', 'pho'], problem: 'full' });
  });
  it('one too long is said, not cut', () => {
    const long = 'a very long thing nobody would ever crave at all';
    expect(addLikes([], ['soup', long], 3)).toEqual({ list: ['soup'], left: [long], problem: 'long' });
  });
});

describe('isOf', () => {
  it('by the name, singular or plural, whole words only', () => {
    expect(isOf('tacos', 'Fish Taco Bowls', [])).toBe(true);
    expect(isOf('ham', 'Graham Cracker Chicken', [])).toBe(false);
  });
  it('by what goes in it', () => {
    expect(isOf('mushrooms', 'Beef Stroganoff', ['8 oz cremini mushrooms, sliced'])).toBe(true);
    expect(isOf('mushrooms', 'Beef Stroganoff', ['1 lb beef', '1 cup noodles'])).toBe(false);
  });
  it('one of a kind: spaghetti is pasta, shrimp is shellfish, ramen is noodles', () => {
    expect(isOf('pasta', 'Weeknight Supper', ['12 oz spaghetti'])).toBe(true);
    expect(isOf('pasta', 'Lemon Gnocchi', [])).toBe(true);
    expect(isOf('shellfish', 'Garlic Bowls', ['1 lb shrimp'])).toBe(true);
    expect(isOf('noodles', 'Tonkotsu Ramen', [])).toBe(true);
  });
  it('broth alone does not make it a chicken dinner', () => {
    expect(isOf('chicken', 'Lentil Soup', ['4 cups chicken broth', '1 cup lentils'])).toBe(false);
    expect(isOf('chicken broth', 'Lentil Soup', ['4 cups chicken broth'])).toBe(true);
  });
});

it('isLeftOut: any one of them is enough; none is never', () => {
  expect(isLeftOut(['tacos', 'mushrooms'], 'Fish Tacos', [])).toBe(true);
  expect(isLeftOut([], 'Fish Tacos', ['mushrooms'])).toBe(false);
});

it('picked: a cuisine or a craving, not only something left out', () => {
  expect(picked({ tastes: ['thai'], cravings: [] })).toBe(true);
  expect(picked({ tastes: [], cravings: ['soup'] })).toBe(true);
  expect(picked({ tastes: [], cravings: [] })).toBe(false);
});
