/**
 * Kroger files every product under categories ("Health & Beauty", "Pharmacy", "Household"...). A grocery list item
 * is food: a product filed under one of these is never offered for it, however well its words fit (a nasal strip
 * is not "strips"). Browser-safe: the list reads this from the products a search saved.
 */
const NON_FOOD =
  /\b(?:health\s*(?:&|and)\s*beauty|health\s*(?:&|and)\s*wellness|health\s*care|healthcare|personal\s*care|beauty|cosmetics?|pharmacy|medicine|vitamins?|supplements?|first\s*aid|skin\s*care|hair\s*care|oral\s*care|feminine|household|cleaning|laundry|paper\s*goods|pets?|automotive|garden|patio|kitchen|home\s*decor|hardware|electronics|apparel|clothing|toys|office|sporting\s*goods|floral)\b/i;

/** True when any of a product's categories is health, beauty, household, pharmacy, pet, car, garden or kitchenware. */
export function isNonFoodCategory(categories: readonly unknown[] | null | undefined): boolean {
  return Array.isArray(categories) && categories.some((c) => typeof c === 'string' && NON_FOOD.test(c));
}
