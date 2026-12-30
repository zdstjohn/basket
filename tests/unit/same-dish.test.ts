import { describe, expect, it } from 'vitest';
import { knownDish } from '@/lib/recipes/search/same-dish';

describe('knownDish', () => {
  it.each([
    ['White Chicken Chili', 'https://www.delish.com/cooking/recipe-ideas/a57946/easy-white-chicken-chili-recipe/'],
    ['Easy Baked Salmon', 'https://www.foodnetwork.com/recipes/food-network-kitchen/the-best-baked-salmon-1-8081733'],
    ['Pizza', 'https://www.tasteofhome.com/recipes/homemade-pizza/'],
  ])('%s is the dish at %s', (title, url) => expect(knownDish(title, [], [url])).toBe(true));

  it.each([
    ['Butternut Squash Pizza', 'https://www.tasteofhome.com/recipes/homemade-pizza/'],
    ['Black Bean Chili', 'https://www.delish.com/a57946/easy-white-chicken-chili-recipe/'],
    ['Beef Stroganoff', 'https://example.com/'],
    ['Beef Stroganoff', 'not a url'],
    ['The Best Easy Recipe', 'https://example.com/easy-recipe'],
  ])('%s is not the dish at %s', (title, url) => expect(knownDish(title, [], [url])).toBe(false));

  it('compares names too', () => {
    expect(knownDish('Best Shrimp Scampi', ['Shrimp Scampi with Linguine'], [])).toBe(true);
    expect(knownDish('Shrimp Tacos', ['Shrimp Scampi'], [])).toBe(false);
  });
});
