import type { Person } from '@/lib/domain/types';

/**
 * Talk to Basket's model prompt. Each favorite is one line "- [<id>] <name>": the model answers favorites by that id
 * and the fake model reads ids in that form. The family's allergies and won't-eats are listed so ideas avoid them;
 * the cards' allergy lines still come from mealFlags, never from this answer.
 */
export function suggestPrompt(o: {
  asks: string[];
  people: Person[];
  favorites: { id: string; name: string }[];
  planned: string[];
  budgetDollars: number;
}): { system: string; prompt: string } {
  const system = [
    'You suggest family dinners for Basket, a meal planner.',
    'Suggest 3 to 5 dinners for the newest ask, read together with the earlier asks.',
    'Favorites the family already has come first: name each by its id, exactly as given in square brackets.',
    'A new idea is a dish title only (no recipe), short enough to search for, e.g. "Sheet-pan chicken fajitas".',
    'Every allergy and every food someone will not eat must be avoided. Respect vegetarian eaters.',
    'Do not repeat a dinner already planned for that week.',
    'For each idea, "why" is one short, plain line saying why it fits the ask. It must never mention allergies, allergens or safety, or call a dish "free" of anything: Basket checks allergies itself from the real ingredients.',
  ].join('\n');
  const family = o.people
    .map((p) => {
      const bits = [`${p.name}, ${p.age}`];
      if (p.diet !== 'none') bits.push(p.diet);
      const allergies = p.allergies ?? [];
      if (allergies.length) bits.push(`allergic to ${allergies.join(', ')}`);
      if (p.dislikes.length) bits.push(`won't eat ${p.dislikes.join(', ')}`);
      return `- ${bits.join('; ')}`;
    })
    .join('\n');
  const favorites = o.favorites.length ? o.favorites.map((f) => `- [${f.id}] ${f.name}`).join('\n') : '- (none yet)';
  const planned = o.planned.length ? o.planned.map((n) => `- ${n}`).join('\n') : '- (nothing yet)';
  const asks = o.asks.map((a, i) => `${i + 1}. ${a}`).join('\n');
  const prompt = [
    `Family:\n${family}`,
    `Weekly grocery budget: $${Math.round(o.budgetDollars)}`,
    `Favorites:\n${favorites}`,
    `Already planned for that week:\n${planned}`,
    `What they said (oldest first; answer the last):\n${asks}`,
  ].join('\n\n');
  return { system, prompt };
}
