import { describe, expect, it } from 'vitest';
import { CUISINE_LABEL, CUISINES, cuisineOf, mainProtein, PROTEIN_LABEL } from '@/lib/domain/variety';
import type { IngredientLine, Role } from '@/lib/domain/types';

function line(canonical: string, role: Role, amount = 1): IngredientLine {
  return { canonical, amount, unit: 'count', role };
}

describe('mainProtein', () => {
  it.each<[string, IngredientLine[], boolean, string | null]>([
    ['Chicken tacos', [line('chicken thighs', 'meat'), line('tortillas', 'pantry')], false, 'chicken'],
    ['Chicken sausage jambalaya', [line('chicken thighs', 'meat'), line('andouille sausage', 'meat')], false, 'chicken'],
    ['Veggie burgers', [line('black beans', 'veg_protein'), line('buns', 'pantry')], false, 'beans'],
    ['Falafel burgers', [line('chickpeas', 'veg_protein')], false, 'chickpeas'],
    ['Mushroom burgers', [line('portobello mushrooms', 'produce'), line('buns', 'pantry')], false, null],
    ['Veggie meatball subs', [line('lentils', 'veg_protein'), line('sub rolls', 'pantry')], false, 'lentils'],
    ['Turkey burgers', [line('ground turkey', 'meat')], false, 'turkey'],
    ['Tuscan white bean soup', [line('chicken broth', 'pantry'), line('cannellini beans', 'veg_protein')], false, 'beans'],
    ['Ratatouille with brie', [line('eggplant', 'produce'), line('brie', 'dairy')], false, null],
    ['Fried rice', [line('rice', 'pantry'), line('eggs', 'dairy', 4)], false, 'eggs'],
    ['Fried rice', [line('rice', 'pantry'), line('eggs', 'dairy', 1)], false, null],
    ['Green bean casserole', [line('green beans', 'produce'), line('cream of mushroom soup', 'pantry')], false, null],
    ['Beef chili', [line('ground beef', 'meat'), line('kidney beans', 'veg_protein')], true, 'beans'],
    ['Pad thai', [line('fish sauce', 'pantry'), line('tofu', 'veg_protein'), line('rice noodles', 'pantry')], false, 'tofu'],
    ['Weeknight supper', [], false, null],
    ['Stir fry', [line('bean sprouts', 'produce'), line('soy sauce', 'pantry')], false, null],
    ['Salmon bowls', [line('salmon fillets', 'fish')], false, 'fish'],
    ['Pasta night', [line('shrimp', 'fish'), line('linguine', 'pantry')], false, 'shellfish'],
  ])('%s → %s', (name, ingredients, everyoneVegetarian, expected) => {
    expect(mainProtein({ name, ingredients, everyoneVegetarian })).toBe(expected);
  });
});

describe('cuisineOf', () => {
  it.each<[string, IngredientLine[], string | null]>([
    ['Chicken tacos', [line('chicken thighs', 'meat')], 'mexican'],
    ['Broccolini quinoa pilaf', [line('broccolini', 'produce'), line('quinoa', 'pantry')], null],
    ['Weeknight bowls', [line('cumin', 'pantry'), line('cilantro', 'produce'), line('limes', 'produce')], 'mexican'],
    ['Weeknight bowls', [line('cumin', 'pantry'), line('rice', 'pantry')], null],
    ['Weeknight bowls', [line('soy sauce', 'pantry'), line('ginger', 'produce'), line('parmesan', 'dairy'), line('basil', 'produce')], null],
    ['Red kidney bean jambalaya', [line('kidney beans', 'veg_protein')], 'cajun'],
    ['Tuscan white bean soup', [line('cannellini beans', 'veg_protein')], 'italian'],
    ['Shrimp étouffée', [line('shrimp', 'fish')], 'cajun'],
    ['Weeknight bowls', [line('jalapeños', 'produce'), line('cumin', 'pantry')], 'mexican'],
    ['Weeknight bowls', [line('olive oil', 'pantry'), line('cucumbers', 'produce')], null],
    ['Weeknight bowls', [line('kalamata olives', 'produce'), line('cucumbers', 'produce')], 'mediterranean'],
  ])('%s → %s', (name, ingredients, expected) => {
    expect(cuisineOf({ name, ingredients })).toBe(expected);
  });
});

describe('labels', () => {
  it('lists the cuisines in order and labels every one', () => {
    expect(CUISINES).toEqual(['mexican', 'italian', 'east_asian', 'indian', 'mediterranean', 'cajun', 'american']);
    expect(CUISINES.map((c) => CUISINE_LABEL[c])).toEqual(
      ['Mexican', 'Italian', 'East Asian', 'Indian', 'Mediterranean', 'Cajun', 'American']);
    expect(PROTEIN_LABEL.beans).toBe('beans');
    expect(PROTEIN_LABEL.eggs).toBe('eggs');
    expect(PROTEIN_LABEL.chicken).toBe('chicken');
  });
});
