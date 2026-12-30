import { soup } from '@/lib/fixtures/soup';
import { tacos } from '@/lib/fixtures/tacos';
import { isOf } from '@/lib/domain/likes';
import type { Taste } from '@/lib/domain/tastes';
import type { IngredientLine } from '@/lib/domain/types';
import type { OwnPage } from './discover';
import type { RecipeOption, SearchHit, WebSearchProvider } from './provider';
import type { Lead } from './spoonacular';

const img = (name: string) => `https://images.example.test/${name}.jpg`;

const base = {
  rating: null, ratingCount: null, likes: null, totalMinutes: 30, servings: 4, structured: null, steps: [] as string[],
} satisfies Partial<RecipeOption>;

const SITES: Record<string, RecipeOption[]> = {
  tacos: [
    {
      ...base, source: 'sites', url: 'https://www.allrecipes.com/recipe/fake-chicken-tacos', site: 'Allrecipes',
      title: 'Chicken tacos', image: img('tacos'), rating: 4.7, ratingCount: 1203,
      ingredients: ['1 lb boneless chicken thighs', '12 corn tortillas', '1 yellow onion'],
      steps: ['Cook the chicken in a skillet over medium heat.', 'Warm the tortillas and fill them.'],
    },
    {
      ...base, source: 'sites', url: 'https://www.budgetbytes.com/fake-taco-bowls', site: 'Budget Bytes',
      title: 'Easy taco bowls', image: img('taco-bowls'), ingredients: ['1 lb ground beef', '1 cup rice', '1 cup cooked chicken'],
    },
  ],
  'beef stew': [
    {
      ...base, source: 'sites', url: 'https://www.budgetbytes.com/fake-beef-stew', site: 'Budget Bytes',
      title: 'Beef stew', image: img('beef-stew'), totalMinutes: 120,
      ingredients: ['2 lb beef chuck', '4 potatoes', '3 carrots'],
    },
  ],
  'pot pie': [
    {
      ...base, source: 'sites', url: 'https://www.tasteofhome.com/recipes/fake-pot-pie', site: 'Taste of Home',
      title: 'Chicken pot pie', image: img('pot-pie'), totalMinutes: 70,
      ingredients: ['2 cups cooked chicken', '1 pie crust', '1 cup frozen peas and carrots'],
    },
  ],
};

const chiliLines: IngredientLine[] = [
  { canonical: 'kidney beans', amount: 2, unit: 'can', role: 'pantry' },
  { canonical: 'diced tomatoes', amount: 1, unit: 'can', role: 'pantry' },
  { canonical: 'yellow onion', amount: 1, unit: 'each', role: 'produce' },
];
const chili = (slug: string, title: string, totalMinutes: number | null): RecipeOption => ({
  ...base, source: 'sites', url: `https://www.budgetbytes.com/fake-${slug}`, site: 'Budget Bytes',
  title, image: img(slug), totalMinutes,
  ingredients: ['2 cans kidney beans', '1 can diced tomatoes', '1 yellow onion'],
  structured: chiliLines,
});

// Busy nights: one quick by its time, one by the slow cooker, one by make-ahead, one slow and one with no time.
// On the big sites (not Spoonacular), so a saved one keeps its time; structured lines, so a draft needs no AI fake.
SITES.chili = [
  chili('weeknight-bean-chili', 'Weeknight bean chili', 25),
  chili('slow-cooker-chili', 'Slow-cooker three-bean chili', 360),
  chili('sunday-chili', 'Sunday chili', 90),
  chili('no-clock-chili', 'Chili with no clock', null),
  chili('make-ahead-chili-bake', 'Make-ahead chili bake', 70),
];

const SPOON: Record<string, RecipeOption[]> = {
  tacos: [
    {
      ...base, source: 'spoonacular', url: 'https://www.example-kitchen.test/sheet-pan-tacos', site: 'Example Kitchen',
      title: 'Sheet pan chicken tacos', image: img('sheet-pan-tacos'), likes: 340,
      ingredients: ['1 lb boneless chicken thighs', '12 corn tortillas', '1 yellow onion'],
      structured: tacos.ingredients,
    },
  ],
  // Both carry structured lines, so a draft built from them keeps these ingredients (the AI fake answers tacos lines).
  // With no SITES entry a Big sites search for "soup" or "pesto" falls back to them, as "lasagna" does.
  soup: [
    {
      ...base, source: 'spoonacular', url: 'https://www.budgetbytes.com/fake-white-bean-mushroom-soup', site: 'Budget Bytes',
      title: 'White bean and mushroom soup', image: img('bean-soup'), likes: 512, totalMinutes: 40,
      ingredients: ['8 oz cremini mushrooms', '2 cans white beans', '1 yellow onion'],
      structured: soup.ingredients,
    },
    {
      ...base, source: 'spoonacular', url: 'https://www.example-kitchen.test/broccolini-quinoa-pilaf', site: 'Example Kitchen',
      title: 'Broccolini quinoa pilaf with toasted almonds', image: img('quinoa-pilaf'), likes: 208, totalMinutes: 30,
      ingredients: ['1 cup quinoa', '2 bunches broccolini', '1/4 cup sliced almonds', '1 lemon'],
      structured: [
        { canonical: 'quinoa', amount: 1, unit: 'cup', role: 'pantry' },
        { canonical: 'broccolini', amount: 2, unit: 'each', role: 'produce' },
        { canonical: 'sliced almonds', amount: 0.25, unit: 'cup', role: 'pantry' },
        { canonical: 'lemon', amount: 1, unit: 'each', role: 'produce' },
      ],
    },
  ],
  pesto: [
    {
      ...base, source: 'spoonacular', url: 'https://www.example-kitchen.test/pesto-pasta', site: 'Example Kitchen',
      title: 'Basil pesto pasta', image: img('pesto-pasta'), likes: 150, totalMinutes: 25,
      ingredients: ['12 oz spaghetti', '1/2 cup basil pesto', '1 cup cherry tomatoes'],
      structured: [
        { canonical: 'spaghetti', amount: 12, unit: 'oz', role: 'pantry' },
        { canonical: 'basil pesto', amount: 0.5, unit: 'cup', role: 'pantry' },
        { canonical: 'cherry tomatoes', amount: 1, unit: 'cup', role: 'produce' },
      ],
    },
  ],
  // Only Spoonacular knows lasagna, so a Big sites search for it falls back.
  lasagna: [
    {
      ...base, source: 'spoonacular', url: 'https://spoonacular.com/fake-lasagna', site: 'Spoonacular',
      title: 'Easy lasagna', image: img('lasagna'), totalMinutes: 75,
      ingredients: ['1 lb ground beef', '12 lasagna noodles'],
      structured: [
        { canonical: 'ground beef', amount: 1, unit: 'lb', role: 'meat' },
        { canonical: 'lasagna noodles', amount: 12, unit: 'each', role: 'pantry' },
      ],
    },
  ],
  'pot pie': [
    {
      ...base, source: 'spoonacular', url: 'https://spoonacular.com/fake-pot-pie', site: 'Spoonacular',
      title: 'Easy pot pie', image: img('easy-pot-pie'), totalMinutes: 60,
      ingredients: ['2 cups cooked chicken', '1 pie crust'],
      structured: [
        { canonical: 'cooked chicken', amount: 2, unit: 'cup', role: 'meat' },
        { canonical: 'pie crust', amount: 1, unit: 'each', role: 'bakery' },
      ],
    },
  ],
};

const lookupFor = (table: Record<string, RecipeOption[]>, query: string): RecipeOption[] => {
  const q = query.toLowerCase();
  const key = Object.keys(table).find((k) => q.includes(k));
  return key ? table[key].map((o) => ({ ...o, steps: [...o.steps] })) : [];
};

export const fakeSiteOptions = (query: string) => lookupFor(SITES, query);
export const fakeSpoonacular = async (query: string) => lookupFor(SPOON, query);

export const fakeWebSearch: WebSearchProvider = {
  async search(query) {
    return fakeSiteOptions(query).map<SearchHit>((o) => ({ url: o.url, title: o.title }));
  },
};

// Plan my week's new recipes: three Spoonacular leads and their own pages. The cod has almonds both in
// Spoonacular's strings and on its page, so a tree-nut allergy drops it before the read and after it.
const ORZO = 'https://www.budgetbytes.com/fake-lemon-orzo-with-peas';
const COD = 'https://www.simplyrecipes.com/fake-almond-crusted-cod';
const GNOCCHI = 'https://pinchofyum.com/fake-sheet-pan-gnocchi';

const LEADS: Lead[] = [
  {
    title: 'Lemon orzo with peas', image: img('lemon-orzo'), url: ORZO,
    ingredients: ['1 1/2 cups orzo', '1 cup frozen peas', '1 lemon', '1/2 cup grated parmesan'],
  },
  {
    title: 'Almond crusted cod', image: img('almond-cod'), url: COD,
    ingredients: ['4 cod fillets', '1 cup sliced almonds', '1 egg', '1 lemon'],
  },
  {
    title: 'Sheet pan gnocchi', image: img('sheet-pan-gnocchi'), url: GNOCCHI,
    ingredients: ['1 lb shelf-stable gnocchi', '1 pint cherry tomatoes', '1 red onion', '2 tbsp olive oil'],
  },
];

const OWN_PAGES: Record<string, OwnPage['recipe']> = {
  [ORZO]: {
    name: 'Lemon Orzo with Peas', servings: 4, image: img('lemon-orzo-page'), rating: 4.8, ratingCount: 2140, totalMinutes: 25,
    ingredients: ['1 1/2 cups orzo pasta', '3 cups vegetable broth', '1 cup frozen peas', '1 lemon', '1/2 cup grated parmesan', '2 cloves garlic'],
    steps: ['Toast the orzo in a little butter.', 'Simmer it in the broth until tender.', 'Stir in the peas, lemon and parmesan.'],
  },
  [COD]: {
    name: 'Almond Crusted Cod', servings: 4, image: img('almond-cod-page'), rating: 4.6, ratingCount: 312, totalMinutes: 30,
    ingredients: ['4 cod fillets', '1 cup sliced almonds', '1 egg', '1 lemon', '2 tbsp butter'],
    steps: ['Dip the cod in egg, then press on the almonds.', 'Bake until the fish flakes.'],
  },
  [GNOCCHI]: {
    name: 'Sheet Pan Gnocchi', servings: 4, image: img('sheet-pan-gnocchi-page'), rating: 4.7, ratingCount: 865, totalMinutes: 35,
    ingredients: ['1 lb shelf-stable gnocchi', '1 pint cherry tomatoes', '1 red onion', '2 tbsp olive oil', '1/2 cup fresh basil'],
    steps: ['Toss everything on a sheet pan.', 'Roast until the gnocchi are golden.'],
  },
};

// Enough more for a household with no dinners of its own: a whole week of new ones, and one to spare.
const MORE: { slug: string; name: string; minutes: number; ingredients: string[] }[] = [
  { slug: 'black-bean-burrito-bowls', name: 'Black bean burrito bowls', minutes: 30, ingredients: ['2 cans black beans', '1 1/2 cups rice', '1 red bell pepper', '1 lime'] },
  { slug: 'skillet-chicken-and-rice', name: 'Skillet chicken and rice', minutes: 45, ingredients: ['1 1/2 lb chicken thighs', '1 cup rice', '2 cups chicken broth', '1 yellow onion'] },
  { slug: 'turkey-meatball-subs', name: 'Turkey meatball subs', minutes: 40, ingredients: ['1 lb ground turkey', '4 sub rolls', '1 jar marinara sauce', '4 slices provolone'] },
  { slug: 'spinach-ricotta-shells', name: 'Spinach and ricotta shells', minutes: 60, ingredients: ['12 oz jumbo shells', '15 oz ricotta', '5 oz baby spinach', '1 jar marinara sauce'] },
  { slug: 'beef-and-broccoli', name: 'Beef and broccoli', minutes: 25, ingredients: ['1 lb flank steak', '4 cups broccoli florets', '1/4 cup soy sauce', '1 cup rice'] },
  { slug: 'veggie-fried-rice', name: 'Veggie fried rice', minutes: 20, ingredients: ['4 cups cooked rice', '3 eggs', '1 cup frozen peas and carrots', '2 tbsp soy sauce'] },
];
for (const m of MORE) {
  const url = `https://www.budgetbytes.com/fake-${m.slug}`;
  LEADS.push({ title: m.name, image: img(m.slug), url, ingredients: m.ingredients });
  OWN_PAGES[url] = {
    name: m.name, servings: 4, image: img(m.slug), rating: 4.5, ratingCount: 400, totalMinutes: m.minutes,
    ingredients: m.ingredients, steps: ['Cook everything until done.', 'Serve warm.'],
  };
}

// What picked tastes find: four dinners of each of these, under their own links, so a week of picks is a week of seven.
const TASTE_DISHES: Partial<Record<Taste, [slug: string, name: string, minutes: number, ingredients: string[]][]>> = {
  italian: [
    ['chicken-cacciatore', 'Chicken cacciatore', 50, ['1 1/2 lb chicken thighs', '1 can crushed tomatoes', '1 red bell pepper', '1 yellow onion']],
    ['sausage-rigatoni', 'Sausage rigatoni', 35, ['1 lb rigatoni', '1 lb Italian sausage', '1 can crushed tomatoes', '1/2 cup grated parmesan']],
    ['mushroom-risotto', 'Mushroom risotto', 45, ['8 oz cremini mushrooms', '1 1/2 cups arborio rice', '4 cups vegetable broth', '1/2 cup grated parmesan']],
    ['tuscan-bean-soup', 'Tuscan bean soup', 30, ['2 cans white beans', '1 bunch kale', '2 carrots', '1 yellow onion']],
  ],
  mexican: [
    ['fish-tacos-with-lime-slaw', 'Fish tacos with lime slaw', 25, ['1 lb cod', '12 corn tortillas', '2 cups shredded cabbage', '2 limes']],
    ['cheese-enchiladas', 'Cheese enchiladas', 50, ['12 corn tortillas', '3 cups shredded cheddar', '1 can enchilada sauce', '1 yellow onion']],
    ['pork-carnitas-bowls', 'Pork carnitas bowls', 70, ['2 lb pork shoulder', '1 1/2 cups rice', '1 can black beans', '2 limes']],
    ['chicken-tortilla-soup', 'Chicken tortilla soup', 40, ['1 lb chicken breast', '1 can diced tomatoes', '4 corn tortillas', '1 avocado']],
  ],
  thai: [
    ['green-curry-with-shrimp', 'Green curry with shrimp', 30, ['1 lb shrimp', '1 can coconut milk', '3 tbsp green curry paste', '1 zucchini']],
    ['basil-chicken-stir-fry', 'Basil chicken stir-fry', 20, ['1 lb ground chicken', '1 cup basil', '1 red bell pepper', '1 cup rice']],
    ['weeknight-pad-thai', 'Weeknight pad thai', 30, ['8 oz rice noodles', '2 eggs', '2 cups bean sprouts', '2 limes']],
    ['coconut-noodle-soup', 'Coconut noodle soup', 35, ['8 oz rice noodles', '2 cans coconut milk', '8 oz tofu', '2 limes']],
  ],
  indian: [
    ['chana-masala', 'Chana masala', 35, ['2 cans chickpeas', '1 can diced tomatoes', '1 yellow onion', '1 cup rice']],
    ['paneer-curry', 'Paneer curry', 30, ['12 oz paneer', '1 can crushed tomatoes', '1 yellow onion', '1 cup rice']],
    ['tandoori-chicken-thighs', 'Tandoori chicken thighs', 45, ['2 lb chicken thighs', '1 cup plain yogurt', '1 lemon', '1 cup rice']],
    ['red-lentil-dal', 'Red lentil dal', 30, ['1 1/2 cups red lentils', '1 can coconut milk', '1 yellow onion', '5 oz baby spinach']],
  ],
};
const TASTE_LEADS: Lead[] = Object.entries(TASTE_DISHES).flatMap(([taste, dishes]) => dishes.map(([slug, name, minutes, ingredients]) => {
  const url = `https://www.budgetbytes.com/fake-${slug}`;
  OWN_PAGES[url] = {
    name, servings: 4, image: img(slug), rating: 4.6, ratingCount: 500, totalMinutes: minutes,
    ingredients, steps: ['Cook everything until done.', 'Serve warm.'],
  };
  return { title: name, image: img(slug), url, ingredients, minutes, tastes: [taste as Taste] };
}));

const copied = (l: Lead): Lead => ({ ...l, ingredients: [...l.ingredients] });
/** A picked taste's dinners; a taste with none of its own here finds nothing. */
export const fakeTasteLeads = (taste: Taste): Lead[] => TASTE_LEADS.filter((l) => l.tastes?.includes(taste)).map(copied);
/** A craving's: every dinner above that is it, of the picked tastes when any is. */
export const fakeCravingLeads = (food: string, tastes: Taste[]): Lead[] => {
  const all = TASTE_LEADS.filter((l) => isOf(food, l.title, l.ingredients));
  const mine = all.filter((l) => l.tastes?.some((t) => tastes.includes(t)));
  return (mine.length > 0 ? mine : all).map(copied);
};

export const fakeLeads = (): Lead[] => LEADS.map((l) => ({ ...l, ingredients: [...l.ingredients] }));

export const fakeOwnPage = (url: string): OwnPage | null => {
  const recipe = OWN_PAGES[url];
  return recipe ? { recipe: { ...recipe, ingredients: [...recipe.ingredients], steps: [...recipe.steps] }, finalUrl: url } : null;
};
