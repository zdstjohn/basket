import { describe, expect, it } from 'vitest';
import {
  COMMON_ALLERGENS, FAMILIES, allergyParts, cleanFood, coversLine, familyFor, matchFood, swapIdeas, unknownParts,
} from '@/lib/domain/families';
import { rawWords, words } from '@/lib/domain/words';

describe('food families', () => {
  // flagged, not "often"
  it.each([
    ['mushrooms', '8 oz cremini mushrooms', 'cremini mushrooms'],
    ['mushrooms', '2 portobello caps', 'portobello'],
    ['mushrooms', 'shiitake', 'shiitake'],
    ['tree nuts', '1/4 cup sliced almonds', 'almonds'],
    ['tree nuts', '2 cups almond flour', 'almond'],
    ['tree nuts', '3 tbsp pine nuts', 'pine nuts'],
    ['tree nuts', 'chopped walnuts', 'walnuts'],
    ['tree nuts', '1 cup cashews', 'cashews'],
    ['peanuts', '2 tbsp peanut butter', 'peanut'],
    ['milk', '1 cup whole milk', 'milk'],
    ['milk', '2 tbsp ghee', 'ghee'],
    ['milk', '4 oz brie', 'brie'],
    ['milk', 'grated parmesan', 'parmesan'],
    ['eggs', '2 large eggs', 'eggs'],
    ['wheat', '1 lb spaghetti', 'spaghetti'],
    ['wheat', '2 cups all-purpose flour', 'flour'],
    ['soy', '14 oz firm tofu', 'tofu'],
    ['fish', '2 anchovy fillets', 'anchovy'],
    ['shellfish', '1 lb shrimp', 'shrimp'],
    ['sesame', '2 tbsp tahini', 'tahini'],
  ])('%s is found in "%s"', (food, line, found) => {
    expect(matchFood(food, line)).toEqual({ found, often: false });
  });
  // flagged as "often has"
  it.each([
    ['tree nuts', '1/2 cup pesto'], ['tree nuts', 'marzipan'], ['fish', '1 tbsp worcestershire sauce'],
    ['wheat', '2 tbsp soy sauce'], ['eggs', '1/4 cup mayonnaise'], ['sesame', '1 cup hummus'], ['shellfish', 'oyster sauce'],
  ])('%s is often in "%s"', (food, line) => expect(matchFood(food, line)?.often).toBe(true));
  // never flagged
  it.each([
    ['tree nuts', '1 butternut squash'], ['tree nuts', '1/4 tsp nutmeg'], ['tree nuts', '1 can coconut milk'],
    ['tree nuts', 'water chestnuts'], ['tree nuts', '2 tbsp peanut butter'], ['tree nuts', '1 doughnut'],
    ['peanuts', 'sliced almonds'], ['milk', '1 can coconut milk'], ['milk', 'almond milk'], ['milk', 'oat milk'],
    ['milk', 'peanut butter'], ['milk', 'cream of tartar'], ['milk', 'butternut squash'], ['milk', 'butter lettuce'],
    ['eggs', '1 eggplant'], ['wheat', 'buckwheat groats'], ['wheat', 'almond flour'], ['wheat', 'corn tortillas'],
    ['wheat', 'rice noodles'], ['shellfish', 'oyster mushrooms'], ['fish', 'goldfish crackers'], ['mushrooms', 'cream of chicken soup'],
  ])('%s is not found in "%s"', (food, line) => expect(matchFood(food, line)).toBeNull());

  it('matches a typed food outside the table as whole words, singular or plural', () => {
    expect(matchFood('beets', '3 medium beets')).toEqual({ found: 'beets', often: false });
    expect(matchFood('beet', '3 medium beets')?.found).toBe('beets');
    expect(matchFood('beets', 'beetroot powder')).toBeNull();
  });
  it('finds a family from any of its names', () => {
    for (const f of ['mushroom', 'Mushrooms', 'cremini']) expect(familyFor(f)?.id).toBe('mushroom');
    for (const f of ['tree nuts', 'tree nut', 'almonds', 'pecan']) expect(familyFor(f)?.id).toBe('tree_nut');
    expect(familyFor('beets')).toBeNull();
  });
  it('spells out what a family covers', () => {
    expect(coversLine('Mushroom')).toBe('Mushrooms covers cremini, portobello, shiitake and the rest.');
    expect(coversLine('tree nuts')).toBe('Tree nuts covers almonds, walnuts, pecans, cashews and the rest.');
    expect(coversLine('beets')).toBeNull();
  });
  it('offers up to three swap ideas, none in the same family, and none at all for an allergen', () => {
    expect(swapIdeas('mushrooms')).toEqual([
      { canonical: 'zucchini', amountPerServing: 0.25, unit: 'each', role: 'produce' },
      { canonical: 'white beans', amountPerServing: 0.25, unit: 'cup', role: 'veg_protein' },
      { canonical: 'carrots', amountPerServing: 0.5, unit: 'each', role: 'produce' },
    ]);
    expect(swapIdeas('beets')).toEqual([]);
    for (const a of COMMON_ALLERGENS) expect(swapIdeas(a)).toEqual([]);
    const first = (plural: string) => swapIdeas(plural)[0];
    expect(first('olives')).toEqual({ canonical: 'capers', amountPerServing: 0.5, unit: 'tbsp', role: 'pantry' });
    expect(first('onions')).toEqual({ canonical: 'celery', amountPerServing: 0.5, unit: 'each', role: 'produce' });
    expect(first('peppers')).toEqual({ canonical: 'zucchini', amountPerServing: 0.25, unit: 'each', role: 'produce' });
    expect(first('tomatoes')).toEqual({ canonical: 'carrots', amountPerServing: 0.5, unit: 'each', role: 'produce' });
    expect(first('cilantro')).toEqual({ canonical: 'parsley', amountPerServing: 0.1, unit: 'bunch', role: 'produce' });
    expect(first('beans')).toEqual({ canonical: 'lentils', amountPerServing: 0.25, unit: 'cup', role: 'veg_protein' });
    for (const f of FAMILIES) {
      expect(swapIdeas(f.plural).length).toBeLessThanOrEqual(3);
      for (const i of swapIdeas(f.plural)) expect(matchFood(f.plural, i.canonical)).toBeNull();
    }
  });
  it('cleans what is typed', () => {
    expect(cleanFood('  Tree   Nuts ')).toBe('tree nuts');
    expect(cleanFood('   ')).toBeNull();
    expect(cleanFood('x'.repeat(41))).toBeNull();
  });
  it('lists the nine common allergens, each with a family', () => {
    expect(COMMON_ALLERGENS).toEqual(['peanuts', 'tree nuts', 'milk', 'eggs', 'wheat', 'soy', 'fish', 'shellfish', 'sesame']);
    for (const a of COMMON_ALLERGENS) expect(familyFor(a)).not.toBeNull();
  });
  // added by the revision
  it.each([
    ['peppers', '1/2 tsp black pepper'], ['peppers', 'salt and pepper'], ['beans', '1 vanilla bean'],
    ['milk', '1 cup soy milk'], ['milk', '2 tbsp almond butter'], ['wheat', '1 cup rice flour'],
  ])('%s is not found in "%s" either', (food, line) => expect(matchFood(food, line)).toBeNull());
  it('a real member beside a prepared food wins over "often"', () => {
    expect(matchFood('tree nuts', '1/2 cup pesto with pine nuts')).toEqual({ found: 'pine nuts', often: false });
    expect(matchFood('peppers', '1 red bell pepper')?.often).toBe(false);
  });
  it('one member on its own is matched as typed, and as its family only when asked wide', () => {
    expect(matchFood('cheddar', '4 oz sharp cheddar')).toEqual({ found: 'cheddar', often: false });
    expect(matchFood('cheddar', '1 cup whole milk')).toBeNull();
    expect(matchFood('cheddar', '1 cup whole milk', { wide: true })).toEqual({ found: 'milk', often: false });
    expect(matchFood('almonds', '1/2 cup pesto', { wide: true })?.often).toBe(true);
    expect(coversLine('cheddar')).toBeNull();
    expect(coversLine('almonds', { wide: true })).toBe('Tree nuts covers almonds, walnuts, pecans, cashews and the rest.');
  });
  it('keeps the words as written', () => {
    expect(rawWords('8 oz Cremini Mushrooms')).toEqual(['oz', 'cremini', 'mushrooms']);
    expect(words('8 oz Cremini Mushrooms')).toEqual(['oz', 'cremini', 'mushroom']);
  });

  // Beyond the pinned table: the data itself stays consistent.
  it('every example in a "covers" line is a member of its family', () => {
    for (const f of FAMILIES) {
      expect(f.examples.length).toBeGreaterThanOrEqual(3);
      expect(f.examples.length).toBeLessThanOrEqual(4);
      for (const e of f.examples) expect(matchFood(f.plural, e)?.often, `${f.id}: ${e}`).toBe(false);
    }
  });
  it('no food is a member of two families', () => {
    const seen = new Map<string, string>();
    for (const f of FAMILIES) {
      for (const m of f.members) {
        const key = words(m).join(' ');
        expect(seen.get(key), `${m} in ${f.id} and ${seen.get(key)}`).toBeUndefined();
        seen.set(key, f.id);
      }
    }
  });
  it('olive oil is not an olive, and a bare "pepper" is not a pepper', () => {
    expect(matchFood('olives', '2 tbsp extra virgin olive oil')).toBeNull();
    expect(matchFood('olives', '1/2 cup kalamata olives')?.found).toBe('kalamata olives');
    expect(matchFood('peppers', '1 pepper, diced')).toBeNull();
    expect(matchFood('peppers', '1 jalapeño')?.found).toBe('jalapeño');
  });

  // Fix round 1: every miss and false alarm from the review probe (wide reading, as an allergy list is read).
  it.each([
    ['tree nuts', '3 tbsp pinenuts'],
    ['tree nuts', '1/2 cup chopped nuts'],
    ['tree nuts', 'nuts, for garnish'],
    ['tree nuts', '1 cup unsweetened almondmilk'],
    ['fish', '1 lb monkfish'],
    ['fish', 'smoked whitefish'],
    ['fish', '2 branzino fillets'],
    ['fish', '1 lb grouper'],
    ['fish', '1 lb swai fillets'],
    ['fish', 'ahi steaks'],
    ['fish', '1 lb hake'],
    ['shellfish', '8 oz langostino tails'],
    ['shellfish', '1 lb cuttlefish'],
    ['milk', '1 cup half & half'],
    ['milk', '1/4 cup Mexican crema'],
    ['milk', 'crumbled cotija'],
    ['milk', '4 oz fontina'],
    ['milk', '1 cup curd'],
    ['milk', '2 cups whole or oat milk'],
    ['milk', '1/2 cup grated Gruyère'],
    ['milk', 'dulce de leche'],
    ['soy', '1 cup soymilk'],
    ['soy', '8 oz bean curd'],
    ['fish', '8 oz imitation crab'],
    ['fish', '6 crab sticks'],
    ['fish', '2 steelhead fillets'],
    ['wheat', '8 oz orecchiette'],
    ['wheat', '4 English muffins'],
    ['wheat', '1 lb rotelle'],
    ['soy', '2 tbsp liquid aminos'],
    ['soy', 'textured vegetable protein'],
    ['wheat', '1 cup breadcrumbs'],
    ['wheat', '1 lb fusilli'],
    ['wheat', '12 oz rotini'],
    ['wheat', '1 lb ziti'],
    ['wheat', '8 oz angel hair'],
    ['wheat', '1 baguette'],
    ['wheat', '4 flatbreads'],
    ['wheat', '1 sheet puff pastry'],
    ['wheat', 'wonton wrappers'],
    ['wheat', '1 cup all-purpose or almond flour'],
    ['peppers', '2 green chiles'],
    ['peppers', '1 jalapeño'],
  ])('%s is found in "%s"', (food, line) => expect(matchFood(food, line, { wide: true })).toMatchObject({ often: false }));
  it.each([
    ['tree nuts', 'amaretti cookies'],
    ['peanuts', '1/2 cup chopped nuts'],
    ['sesame', '1 tbsp zaatar'],
    ['sesame', 'everything but the bagel seasoning'],
    ['sesame', '1 tbsp furikake'],
    ['sesame', '2 tbsp dukkah'],
    ['shellfish', '2 tbsp red curry paste'],
    ['milk', '1 cup tzatziki'],
    ['eggs', 'bearnaise sauce'],
    ['soy', '2 tbsp oyster sauce'],
    ['eggs', '1/4 cup tartar sauce'],
    ['soy', '2 tbsp kecap manis'],
    ['soy', '1 tbsp gochujang'],
    ['wheat', '2 frozen waffles'],
    ['eggs', '2 frozen waffles'],
    ['milk', '2 frozen waffles'],
    ['wheat', '1.5 oz cereal'],
    ['peanuts', '1 granola bars'],
  ])('%s is often in "%s"', (food, line) => expect(matchFood(food, line, { wide: true })?.often).toBe(true));
  it.each([
    ['shellfish', 'oyster crackers'],
    ['milk', '1 bunch Swiss chard'],
    ['milk', '1 cup cashew cream'],
    ['milk', '1 lb romano beans'],
    ['milk', '2 oz cacao butter'],
  ])('%s is not found in "%s"', (food, line) => expect(matchFood(food, line, { wide: true })).toBeNull());

  // Typed allergies that name no family, read wide: what each one must catch.
  it.each([
    ['cashew nuts', '1 cup cashews'], ['cashew nuts', 'sliced almonds'], ['nuts', 'chopped walnuts'], ['nut', '1 cup pecans'],
    ['treenuts', '1/2 cup hazelnuts'], ['tree-nut', 'pine nuts'], ['macadamia nuts', '1/2 cup macadamias'],
    ['dairy', '1 cup milk'], ['dairy', '2 tbsp butter'], ['dairy', '4 oz cheddar'], ["cow's milk", '1 cup whole milk'],
    ['egg whites', '2 eggs'], ['sesame seeds', '2 tbsp tahini'], ['peanut butter', '1 cup peanuts'],
    ['shell fish', '1 lb shrimp'], ['seafood', '1 lb shrimp'], ['seafood', '2 salmon fillets'],
    ['gluten', '1 cup all-purpose flour'], ['gluten', '1 lb spaghetti'], ['gluten', '1 cup pearl barley'], ['gluten', '1 cup rye flour'],
    ['gluten', '1 bottle beer'], ['gluten', '2 tbsp malt vinegar'], ['gluten', '1 cup spelt'], ['gluten', 'triticale berries'],
    ['wheat flour', 'all-purpose flour'], ['soy beans', '14 oz firm tofu'], ['soy beans', 'shelled edamame'],
  ])('typed "%s" is found in "%s"', (food, line) => {
    expect(matchFood(food, line, { wide: true })).not.toBeNull();
  });
  it.each([
    ['cashew nuts', '1 can coconut milk'], ['cashew nuts', '1 butternut squash'], ['dairy', 'almond milk'], ['dairy', 'oat milk'],
    ['dairy', 'peanut butter'], ['almond milk', '1 cup whole milk'], ['egg whites', '1 eggplant'], ['seafood', 'oyster mushrooms'],
    ['gluten', 'buckwheat groats'], ['gluten', 'almond flour'], ['nuts', '1 nutmeg'],
  ])('typed "%s" is not found in "%s"', (food, line) => {
    expect(matchFood(food, line, { wide: true })).toBeNull();
  });
  it('typed allergies are read wide only: a won\'t-eat list stays exact', () => {
    expect(matchFood('cashew nuts', '1 cup cashews')).toBeNull();
    expect(matchFood('dairy', '1 cup milk')).toBeNull();
    expect(matchFood('nuts', 'chopped walnuts')).toBeNull();
    expect(matchFood('cashew nuts', '1 cup cashew nuts')?.found).toBe('cashew nuts');
  });
  it('a typed allergy that names no family still shows what it covers', () => {
    expect(coversLine('cashew nuts', { wide: true })).toBe('Tree nuts covers almonds, walnuts, pecans, cashews and the rest.');
    expect(coversLine('nuts', { wide: true })).toBe(
      'Peanuts covers peanuts, peanut butter, groundnuts and the rest. '
      + 'Tree nuts covers almonds, walnuts, pecans, cashews and the rest.',
    );
    expect(coversLine('dairy', { wide: true })).toBe('Milk covers cheese, butter, yogurt, cream and the rest.');
    expect(coversLine('cashew nuts')).toBeNull();
    expect(coversLine('seafood', { wide: true })).toContain('Shellfish covers');
    expect(coversLine('beets', { wide: true })).toBe('Basket can\u2019t check beets for you. Check every label.');
  });
  it('"or" keeps the word that is still the real food', () => {
    expect(matchFood('milk', '2 cups whole or oat milk')?.found).toBe('milk');
    expect(matchFood('wheat', '1 cup all-purpose or almond flour')?.found).toBe('flour');
    expect(matchFood('milk', '1 cup oat milk')).toBeNull();
  });
  it('reads a decomposed accent the same as a composed one', () => {
    expect(rawWords('jalapen\u0303o')).toEqual(['jalapeño']);
    expect(matchFood('peppers', '1 jalapen\u0303o')?.found).toBe('jalapeño');
    expect(matchFood('milk', 'grated Gruye\u0300re')?.found).toBe('gruyère');
  });
  it('chiles and chilies are chile and chili, for won\'t-eat peppers too', () => {
    expect(words('green chiles and red chilies')).toEqual(['green', 'chile', 'and', 'red', 'chili']);
    expect(matchFood('peppers', '2 green chiles')?.often).toBe(false);
    expect(matchFood('peppers', '2 red chilies')?.often).toBe(false);
  });

  // Fix round 2
  it.each([
    ['dairy products', '1 cup milk'], ['all dairy', '2 tbsp butter'], ['gluten and dairy', '1 cup milk'],
    ['gluten and dairy', '1 lb spaghetti'], ['eggs and dairy', '2 large eggs'], ['eggs and dairy', '4 oz cheddar'],
    ['all shell fish', '1 lb shrimp'], ['gluten free dairy free', '1 cup milk'], ['no gluten', '1 cup rye flour'],
  ])('typed "%s" is found in "%s" (aliases read inside longer text)', (food, line) => {
    expect(matchFood(food, line, { wide: true })).not.toBeNull();
  });
  it('"all shell fish" is shellfish, never fish', () => {
    expect(matchFood('all shell fish', '2 salmon fillets', { wide: true })).toBeNull();
    expect(coversLine('all shell fish', { wide: true })).toBe('Shellfish covers shrimp, crab, lobster, scallops and the rest.');
    expect(coversLine('dairy products', { wide: true })).toBe('Milk covers cheese, butter, yogurt, cream and the rest.');
  });
  it.each([
    ['milk', 'almond or oat milk'], ['milk', 'water or coconut milk'], ['milk', 'jam or peanut butter'],
    ['wheat', 'lettuce wraps or corn tortillas'], ['wheat', 'zucchini or rice noodles'],
    ['tree nuts', 'bamboo shoots or water chestnuts'], ['beans', 'asparagus or green beans'], ['milk', '8 oz bean curd'],
  ])('%s is not found in "%s"', (food, line) => expect(matchFood(food, line, { wide: true })).toBeNull());
  it.each([
    ['milk', 'whole or oat milk'], ['milk', 'skim or almond milk'], ['milk', 'low-fat or coconut milk'],
    ['milk', "cow's or oat milk"], ['wheat', 'all-purpose or almond flour'], ['wheat', 'white or rice flour'],
    ['milk', '1 cup 2% or oat milk'], ['milk', '1 cup 1% or almond milk'], ['milk', '1 cup nonfat or oat milk'],
    ['milk', '1 cup lowfat or soy milk'], ['milk', '1 cup 2 % or oat milk'],
  ])('%s is still found in "%s"', (food, line) => expect(matchFood(food, line, { wide: true })).not.toBeNull());
  it('a plain "or" still lets the plant milk through', () => {
    expect(matchFood('milk', '1 cup oat or almond milk', { wide: true })).toBeNull();
  });
  it('reports za’atar as written, not "atar"', () => {
    expect(matchFood('sesame', '1 tbsp za\'atar')).toEqual({ found: 'za atar', often: true });
    expect(matchFood('sesame', '1 tbsp za’atar')).toEqual({ found: 'za atar', often: true });
    expect(matchFood('sesame', '1 tbsp zaatar')).toEqual({ found: 'zaatar', often: true });
  });
  it('chillies is chili', () => expect(words('2 red chillies')).toEqual(['red', 'chili']));

  // 0.8.1 hotfix (audit P2-H1, P2-M1): typed allergies that missed obvious foods. Read wide, as allergies are.
  it.each([
    ['nuts', '1 cup peanuts'], ['nuts', '1 peanut'], ['nuts', '2 tbsp peanut butter'], ['nuts', '1/4 cup peanut sauce'],
    ['nuts', 'chicken satay'], ['nuts', 'pad thai'], ['nuts', 'kung pao chicken'], ['nuts', '1 cup trail mix'],
    ['nuts', '1 cup mixed nuts'], ['nuts', '2 tbsp nut butter'], ['nuts', '1 cup mole sauce'], ['nuts', '2 granola bars'],
    ['nuts', '1 cup groundnuts'], ['nut', '1 cup peanuts'], ['nut', '2 tbsp peanut butter'], ['nut', 'pad thai'],
    ['tree nuts and peanuts', '2 tbsp peanut butter'], ['tree nuts and peanuts', 'chopped walnuts'],
    ['nuts and dairy', '2 tbsp peanut butter'], ['all nuts', '1 cup peanuts'],
    ['beans', '1 can chickpeas'], ['beans', '1 can garbanzo beans'], ['beans', '1/2 cup hummus'],
    ['legumes', '1 can chickpeas'], ['legumes', '1 cup peanuts'], ['legumes', '1 can black beans'],
    ['legumes', '1/2 cup hummus'], ['legumes', '1 cup red lentils'],
    ['chickpeas', '1 can garbanzo beans'], ['chickpeas', '1/2 cup hummus'], ['chickpea', '1 can garbanzo beans'],
    ['dairy', '1/2 cup pesto'], ['milk', '1/2 cup pesto'], ['dairy', '1 cup chocolate chips'], ['milk', '1 cup chocolate chips'],
    ['eggs', '1 lb fresh pasta'], ['eggs', '8 oz egg pasta'], ['eggs', '8 oz egg noodles'], ['egg', '1 lb fresh pasta'],
    ['eggs', '1 cup pancake mix'], ['eggs', '1 lb frozen meatballs'],
    ['mustard', '1 tbsp dijon'], ['mustard', '1 tbsp Dijon mustard'], ['mustard', '2 tsp whole grain mustard'],
  ])('0.8.1: typed "%s" is found in "%s"', (food, line) => {
    expect(matchFood(food, line, { wide: true })).not.toBeNull();
  });
  it.each([
    ['dairy', '1/2 cup pesto'], ['milk', '1 cup chocolate chips'], ['eggs', '1 lb fresh pasta'], ['nuts', 'pad thai'],
  ])('0.8.1: typed "%s" flags "%s" as often', (food, line) => {
    expect(matchFood(food, line, { wide: true })?.often).toBe(true);
  });
  it.each([
    ['tree nuts', '2 tbsp peanut butter'], ['tree nuts', '1 cup peanuts'], ['tree nut', 'pad thai'],
    ['peanuts', 'chopped walnuts'], ['peanut', '1 cup cashews'], ['cashew nuts', '1 cup peanuts'],
  ])('0.8.1: typed "%s" still stays narrow: not found in "%s"', (food, line) => {
    expect(matchFood(food, line, { wide: true })).toBeNull();
  });
  // Every `not` of the families the hotfix touches still holds.
  const nots = (id: string): string[] => FAMILIES.find((f) => f.id === id)?.not ?? [];
  it.each([
    ...nots('tree_nut').flatMap((n) => [['nuts', n], ['nut', n]]),
    ...['1 butternut squash', '1/4 tsp nutmeg', '1 can coconut milk', '1 doughnut'].map((l) => ['nuts', l]),
    ...nots('milk').flatMap((n) => [['dairy', n], ['milk', n]]),
    ...nots('bean').flatMap((n) => [['beans', n], ['chickpeas', n]]),
    ...['vanilla bean', 'coffee bean', 'cocoa bean', 'jelly bean'].map((n) => ['legumes', n]),
    ['eggs', '1 eggplant'],
  ])('0.8.1: typed "%s" is not found in "%s"', (food, line) => {
    expect(matchFood(food, line, { wide: true })).toBeNull();
  });
  it('0.8.1: "nuts" spells out both families; "tree nuts" and "peanuts" stay one', () => {
    expect(coversLine('nut', { wide: true })).toContain('Peanuts covers');
    expect(coversLine('nut', { wide: true })).toContain('Tree nuts covers');
    expect(coversLine('tree nuts', { wide: true })).toBe('Tree nuts covers almonds, walnuts, pecans, cashews and the rest.');
    expect(coversLine('peanuts', { wide: true })).toBe('Peanuts covers peanuts, peanut butter, groundnuts and the rest.');
    expect(coversLine('mustard', { wide: true })).toContain('dijon');
  });
  it('0.8.1: a chickpea allergy keeps other beans; "beans" covers chickpeas', () => {
    expect(matchFood('chickpeas', '1 can white beans', { wide: true })).toBeNull();
    expect(coversLine('beans', { wide: true })).toBe(
      'Beans covers black beans, kidney beans, pinto beans and the rest. '
      + 'Chickpeas covers chickpeas, garbanzo beans, hummus and the rest.',
    );
  });
  it('0.8.1: a won\'t-eat "nuts" stays exact', () => {
    expect(matchFood('nuts', '1 cup peanuts')).toBeNull();
  });

  // 0.8.1 fix round 1: beans and chickpeas inside a longer typed allergy; the "chick pea" spelling.
  it.each([
    ['beans and eggs', '1 can black beans'], ['beans and eggs', '2 large eggs'], ['beans and eggs', '1/2 cup hummus'],
    ['chickpeas and sesame', '4 falafel'], ['chickpeas and sesame', '8 oz chickpea pasta'], ['chickpeas and sesame', '2 tbsp tahini'],
    ['chick peas', '1 can garbanzo beans'], ['chick pea', '1/2 cup hummus'], ['chickpeas', '1 can chick peas'],
    ['beans', '1 can chick peas'],
  ])('0.8.1 round 1: typed "%s" is found in "%s"', (food, line) => {
    expect(matchFood(food, line, { wide: true })).not.toBeNull();
  });
  it.each([
    ['soy beans', '1 can black beans'], ['green beans and eggs', '1 can black beans'], ['chickpeas and sesame', '1 can black beans'],
  ])('0.8.1 round 1: typed "%s" is not found in "%s"', (food, line) => {
    expect(matchFood(food, line, { wide: true })).toBeNull();
  });

  // 0.8.2 (Fable's allergy review after 0.8.1): every typed allergy checked; everyday dishes, sesame, fish, aliases.
  const wide = (food: string, line: string) => matchFood(food, line, { wide: true });
  it.each([
    // several allergies in one box: each one is checked, known or not
    ['peanuts, kiwi', '2 kiwis'], ['peanuts, kiwi', '1 cup peanuts'], ['kiwi, peanuts', '1 kiwi'],
    ['garlic and onions', '1 yellow onion'], ['garlic and onions', '2 cloves garlic'], ['garlic and onions', '4 scallions'],
    ['eggs & corn', '6 corn tortillas'], ['eggs & corn', '2 large eggs'], ['milk / strawberries', '2 tbsp strawberry jam'],
    ['milk / strawberries', '1 cup whole milk'], ['tomatoes and peppers', '1 red bell pepper'],
    ['tomatoes and peppers', '1 cup cherry tomatoes'], ['peanuts; kiwi', '1 kiwi'], ['no peanuts, no kiwi', '1 kiwi'],
    // aliases
    ['celiac', '2 cups all-purpose flour'], ['celiac', '1 loaf bread'], ['celiac', '1 lb pasta'], ['celiac', '1 cup pearl barley'],
    ['coeliac', '1 cup rye flour'], ['crustaceans', '1 lb shrimp'], ['crustacean', '1 lb crab'], ['shellfish (crustaceans)', '1 lobster'],
    ['molluscs', '2 lb clams'], ['corn', '2 tbsp cornstarch'], ['corn', '1 cup cornmeal'], ['corn', '1 bag popcorn'],
    ['corn', '1 cup polenta'], ['corn', '2 cups masa harina'], ['corn', '1 bag tortilla chips'], ['corn', '1 cup grits'],
    ['corn', '1 can sweet corn'], ['corn and eggs', '2 tbsp cornstarch'], ['pork', '6 slices bacon'], ['pork', '1 lb ham'],
    ['pork', '4 oz prosciutto'], ['pork', '4 oz pancetta'], ['pork', '8 oz chorizo'], ['pork', '1 lb pork chops'],
    // sesame
    ['sesame', '4 hamburger buns'], ['sesame', '6 burger buns'], ['sesame', '4 bagels'], ['sesame', '6 falafel'],
    ['sesame', '1/4 cup hoisin sauce'], ['sesame', '1/4 cup teriyaki sauce'], ['sesame', '1 tbsp chili crisp'],
    ['sesame', 'sushi rice and fillings'], ['sesame', '1 cup baba ganoush'], ['sesame', '1 cup baba ghanoush'],
    ['sesame', '2 tbsp tahina'], ['sesame', '1 tbsp gomashio'], ['sesame', '1 tbsp everything seasoning'],
    // fish and shellfish in sauces and by name
    ['fish', '2 tbsp fish sauce'], ['fish', '2 tbsp nam pla'], ['fish', '1 tbsp nuoc mam'], ['fish', '1 cup kimchi'],
    ['fish', '1 tbsp worcestershire sauce'], ['fish', '1/4 cup caesar dressing'], ['fish', '2 tbsp green curry paste'],
    ['fish', '2 sockeye fillets'], ['fish', '1 lb coho'], ['fish', '1 lb chinook'], ['fish', '1 lb lingcod'],
    ['fish', '1 can albacore'], ['fish', '1 lb pollock'], ['fish', '1 lb tilapia'], ['fish', '1 lb sablefish'],
    ['fish', '1 lb walleye'], ['fish', '2 kippers'], ['fish', '1 can tunafish'], ['fish', '1 can skipjack'],
    ['fish', '2 yellowfin steaks'], ['shellfish', '1 cup kimchi'], ['shellfish', '2 tbsp curry paste'],
    ['shellfish', '2 tbsp green curry paste'], ['shellfish', '2 tbsp tom yum paste'], ['shellfish', 'pad thai'],
    ['shellfish', '1 dungeness'], ['shellfish', '1 geoduck'], ['shellfish', '12 escargot'], ['seafood', '1 cup kimchi'],
  ])('0.8.2: typed "%s" is found in "%s"', (food, line) => expect(wide(food, line)).not.toBeNull());

  // everyday dishes raise milk, egg and wheat as "often" at least
  it.each([
    ...['pizza', 'mac and cheese', 'lasagna', 'quesadilla', 'cheesecake', 'milkshake', 'french toast', 'pancakes', 'cookies',
      'waffles', 'chocolate', 'frosting', 'gelato', 'clam chowder', 'tikka masala sauce', 'naan', 'croissant', 'creamed spinach',
    ].map((l) => ['milk', l]),
    ...['pizza', 'lasagna'].map((l) => ['dairy', l]),
    ...['french toast', 'cookies', 'pancakes', 'waffles', 'chicken nuggets', 'quiche', 'frittata', 'omelet', 'cake', 'muffins',
      'cupcakes', 'donuts', 'crepes', 'cornbread', 'caesar dressing', 'ranch dressing', 'potato salad', 'coleslaw', 'carbonara',
      'ravioli', 'gnocchi', 'meatloaf', 'breaded chicken', 'fried rice', 'pad thai', 'lasagna',
    ].map((l) => ['eggs', l]),
    ...['pizza', 'mac and cheese', 'mac & cheese', 'macaroni and cheese', 'chicken nuggets', 'pancakes', 'waffles', 'cookies',
      'quesadilla', 'french toast', 'lasagna', 'cake', 'muffins', 'brownies', 'donuts', 'chicken tenders', 'fish sticks',
      'corn dogs', 'dumplings', 'potstickers', 'egg rolls', 'lo mein', 'dinner rolls', 'toast', 'sandwich', 'burrito',
      'meatballs', 'oyster sauce', 'cream of mushroom soup', 'soba', 'shortbread', 'challah', 'matzo',
    ].flatMap((l) => [['wheat', l], ['gluten', l], ['celiac', l]]),
    ['peanuts', 'PB&J sandwich'], ['peanuts', '2 tbsp crunchy pb'], ['peanuts', 'massaman curry paste'],
    ['tree nuts', 'chicken korma'], ['tree nuts', 'romesco'], ['tree nuts', 'muesli'], ['tree nuts', 'biscotti'],
    ['soy', '1/4 cup stir-fry sauce'], ['soy', '4 veggie burgers'], ['soy', 'bulgogi marinade'],
    ['milk', 'contains dairy'], ['wheat', 'contains gluten'], ['tree nuts', 'may contain treenuts'],
  ])('0.8.2: typed "%s" flags "%s"', (food, line) => expect(wide(food, line)).not.toBeNull());
  it.each([
    ['milk', 'pizza'], ['wheat', 'pizza'], ['eggs', 'french toast'], ['wheat', 'chicken nuggets'], ['eggs', 'cookies'],
    ['milk', 'quesadilla'], ['sesame', 'hamburger buns'], ['shellfish', 'kimchi'], ['fish', 'kimchi'], ['shellfish', 'pad thai'],
    ['fish', 'worcestershire sauce'], ['fish', 'caesar dressing'],
  ])('0.8.2: typed "%s" flags "%s" as often', (food, line) => expect(wide(food, line)?.often).toBe(true));
  it('0.8.2: pork sausage is "often"; corn and pork foods are real', () => {
    expect(wide('pork', '1 lb Italian sausage')?.often).toBe(true);
    expect(wide('pork', '6 slices bacon')?.often).toBe(false);
    expect(wide('corn', '2 tbsp cornstarch')?.often).toBe(false);
  });
  it('0.8.2: an onion or pepper allergy catches onion powder and pepper jack; a won\'t-eat does not', () => {
    expect(wide('onions', '1 tsp onion powder')).not.toBeNull();
    expect(wide('garlic and onions', '1 tsp onion salt')).not.toBeNull();
    expect(wide('peppers', '4 oz pepper jack')).not.toBeNull();
    expect(matchFood('onions', '1 tsp onion powder')).toBeNull();
    expect(matchFood('peppers', '4 oz pepper jack')).toBeNull();
  });
  it.each([
    ['tree nuts', 'water chestnuts'], ['tree nuts', '1/4 tsp nutmeg'], ['tree nuts', '1 butternut squash'],
    ['tree nuts', '1 cup shredded coconut'], ['nuts', '1 cup shredded coconut'], ['milk', '2 oz cocoa butter'],
    ['milk', '2 tbsp peanut butter'], ['milk', '1 can coconut milk'], ['milk', '1 cup almond milk'], ['milk', '4 oz creamed coconut'],
    ['beans', '1 lb green beans'], ['beans', '1 cup bean sprouts'], ['eggs', '1 eggplant'], ['eggs', '4 rice cakes'],
    ['wheat', '4 rice cakes'], ['wheat', 'corn tortillas'], ['wheat', 'rice noodles'], ['celiac', 'corn tortillas'],
    ['shellfish', 'oyster mushrooms'], ['shellfish', 'oyster crackers'], ['peanuts, kiwi', 'chopped walnuts'],
    ['corn', 'black peppercorns'], ['pork', '4 hamburger buns'], ['garlic and onions', '1 cup cherry tomatoes'],
    ['peppers', '1/2 tsp black pepper'], ['peppers', 'salt and pepper'], ['green beans and eggs', '1 can black beans'],
    ['crustaceans', '2 salmon fillets'], ['fish', 'goldfish crackers'],
  ])('0.8.2: typed "%s" is still not found in "%s"', (food, line) => expect(wide(food, line)).toBeNull());
  it('0.8.2: the covers line names every typed allergy, and says which ones Basket can’t check', () => {
    expect(coversLine('peanuts, kiwi', { wide: true })).toBe(
      'Peanuts covers peanuts, peanut butter, groundnuts and the rest. Basket can’t check kiwi for you. Check every label.',
    );
    expect(coversLine('garlic and onions', { wide: true })).toBe(
      'Onions covers onions, shallots, scallions and the rest. Basket can’t check garlic for you. Check every label.',
    );
    expect(coversLine('kiwi and lychee', { wide: true })).toBe('Basket can’t check kiwi or lychee for you. Check every label.');
    expect(coversLine('kiwi', { wide: true })).toBe('Basket can\u2019t check kiwi for you. Check every label.');
    expect(coversLine('half and half', { wide: true })).toBe('Milk covers cheese, butter, yogurt, cream and the rest.');
    expect(coversLine('celiac', { wide: true })).toBe('Wheat covers flour, bread, pasta, couscous and the rest.');
    expect(coversLine('crustaceans', { wide: true })).toBe('Shellfish covers shrimp, crab, lobster, scallops and the rest.');
    expect(coversLine('corn', { wide: true })).toContain('cornstarch');
    expect(coversLine('pork', { wide: true })).toContain('bacon');
  });
  it('0.8.2: allergyParts names every typed part, in typed order', () => {
    expect(allergyParts('peanuts, kiwi').map((p) => p.word)).toEqual(['peanuts', 'kiwi']);
    expect(allergyParts('garlic and onions').map((p) => p.word)).toEqual(['garlic', 'onions']);
    expect(allergyParts('eggs and dairy').map((p) => p.word)).toEqual(['eggs', 'dairy']);
    expect(allergyParts('celiac').map((p) => p.word)).toEqual(['gluten']);
  });

  // 0.8.2 fix round 1: each typed part is matched on its own; a family's `not` never hides a typed part.
  it.each([
    ['salt and pepper', '1 red bell pepper'], ['salt and pepper', '1 jalapeño'], ['salt and pepper', '1 tsp salt'],
    ['peanuts, salt and pepper', '1 red bell pepper'], ['peanuts, salt and pepper', '1 cup peanuts'],
    ['peanuts, salt and pepper', '1 tsp salt'], ['kiwi, beans', '1 can chickpeas'], ['kiwi, beans', '1/2 cup hummus'],
    ['kiwi, beans', '1 can black beans'], ['kiwi, beans', '2 kiwis'], ['kiwi; beans', '1/2 cup hummus'],
    ['kiwi / beans', '1 can garbanzo beans'], ['milk, nuts', '2 tbsp peanut butter'], ['kiwi, gluten', '1 cup pearl barley'],
    ['mac and cheese', '1 cup whole milk'], ['mac and cheese', '1 lb spaghetti'], ['mac and cheese', '1 box mac and cheese'],
    ['mac & cheese', '4 oz cheddar'],
  ])('0.8.2 round 1: typed "%s" is found in "%s"', (food, line) => expect(wide(food, line)).not.toBeNull());
  it.each([
    ['kiwi, beans', '1 lb green beans'], ['kiwi, green beans', '1 can black beans'], ['kiwi, almond milk', '1 cup whole milk'],
    ['kiwi, tree nuts', '2 tbsp peanut butter'], ['salt and pepper', '1/2 tsp black pepper'],
  ])('0.8.2 round 1: typed "%s" is still not found in "%s"', (food, line) => expect(wide(food, line)).toBeNull());
  it('0.8.2 round 1: covers lines and parts follow each typed part', () => {
    expect(coversLine('salt and pepper', { wide: true })).toBe(
      'Peppers covers bell peppers, jalapeños, chili peppers and the rest. Basket can’t check salt for you. Check every label.',
    );
    expect(coversLine('kiwi, beans', { wide: true })).toBe(
      'Beans covers black beans, kidney beans, pinto beans and the rest. '
      + 'Chickpeas covers chickpeas, garbanzo beans, hummus and the rest. Basket can’t check kiwi for you. Check every label.',
    );
    expect(coversLine('kiwi allergy', { wide: true })).toBe('Basket can’t check kiwi for you. Check every label.');
    expect(coversLine('beets')).toBeNull();
    expect(allergyParts('salt and pepper').map((p) => p.word)).toEqual(['salt', 'peppers']);
    expect(allergyParts('kiwi, beans').map((p) => p.word)).toEqual(['kiwi', 'beans']);
    expect(allergyParts('mac and cheese')).toEqual([{ word: 'mac and cheese', ids: ['milk', 'wheat'] }]);
    expect(unknownParts('mac and cheese')).toEqual([]);
  });
});
