import type { SwapIdea } from './types';
import { rawWords, singular, words } from './words';

export interface Family {
  id: string; // 'tree_nut'
  label: string; // 'tree nut'
  plural: string; // 'tree nuts'
  members: string[]; // foods that are it: 'almond', 'pine nut'
  often: string[]; // prepared foods that usually contain it: 'pesto'
  not: string[]; // phrases that look like it but are not: 'water chestnut', 'coconut milk'
  examples: string[]; // three or four members for the "covers" line, in order
}

// Phrases are matched as whole words, singular or plural, so "nut" never matches "butternut" or "nutmeg".
// A food belongs to one family only (a test checks it); `often` may repeat across families.
export const FAMILIES: readonly Family[] = [
  {
    id: 'mushroom', label: 'mushroom', plural: 'mushrooms',
    members: [
      'mushroom', 'cremini', 'crimini', 'baby bella', 'portobello', 'portabella', 'shiitake', 'enoki',
      'chanterelle', 'porcini', 'morel', 'maitake', 'matsutake',
    ],
    often: ['stroganoff', 'duxelles'],
    not: [],
    examples: ['cremini', 'portobello', 'shiitake'],
  },
  {
    id: 'tree_nut', label: 'tree nut', plural: 'tree nuts',
    members: [
      'nut', 'pinenut', 'almondmilk', 'almond', 'walnut', 'pecan', 'cashew', 'pistachio', 'hazelnut',
      'filbert', 'macadamia', 'brazil nut', 'pine nut', 'pignoli', 'chestnut', 'mixed nut',
    ],
    often: [
      'amaretti', 'pesto', 'marzipan', 'frangipane', 'amaretto', 'nutella', 'praline', 'nougat', 'baklava',
      'granola', 'trail mix', 'macaron', 'gianduja', 'nut butter', 'nut milk', 'nut flour', 'nut meal',
    ],
    not: ['water chestnut'],
    examples: ['almonds', 'walnuts', 'pecans', 'cashews'],
  },
  {
    id: 'peanut', label: 'peanut', plural: 'peanuts',
    members: ['peanut', 'groundnut'],
    often: ['nut', 'satay', 'trail mix', 'mixed nut', 'nut butter', 'pad thai', 'kung pao', 'mole', 'granola bar'],
    not: [],
    examples: ['peanuts', 'peanut butter', 'groundnuts'],
  },
  {
    id: 'milk', label: 'milk', plural: 'milk',
    members: [
      'half half', 'crema', 'cotija', 'fontina', 'curd', 'dulce de leche', 'milk', 'buttermilk', 'butter',
      'buttercream', 'butterscotch', 'ghee', 'cream', 'half and half', 'cheese', 'yogurt', 'yoghurt', 'kefir',
      'whey', 'casein', 'caseinate', 'lactose', 'paneer', 'ricotta', 'mascarpone', 'feta', 'brie',
      'camembert', 'cheddar', 'parmesan', 'parmigiano', 'pecorino', 'romano', 'asiago', 'mozzarella',
      'provolone', 'gouda', 'gruyere', 'gruyère', 'swiss', 'havarti', 'colby', 'monterey jack', 'pepper jack',
      'manchego', 'halloumi', 'burrata', 'gorgonzola', 'queso', 'quark', 'labneh', 'skyr', 'creme fraiche',
      'crème fraîche',
    ],
    often: [
      'tzatziki', 'alfredo', 'ranch', 'caramel', 'custard', 'pudding', 'bechamel', 'béchamel', 'creamer', 'waffle',
      'pesto', 'chocolate chip', 'white chocolate',
    ],
    not: [
      'bean curd', 'swiss chard', 'romano bean', 'cashew cream', 'cacao butter', 'coconut milk',
      'almond milk', 'oat milk', 'soy milk', 'rice milk', 'cashew milk', 'coconut cream', 'peanut butter',
      'almond butter', 'cashew butter', 'sunflower butter', 'nut butter', 'apple butter', 'cocoa butter',
      'butter lettuce', 'butter bean', 'cream of tartar', 'coconut butter', 'shea butter', 'cream of coconut',
      'coconut yogurt',
    ],
    examples: ['cheese', 'butter', 'yogurt', 'cream'],
  },
  {
    id: 'egg', label: 'egg', plural: 'eggs',
    members: ['egg', 'eggnog', 'yolk', 'albumin', 'albumen'],
    often: [
      'tartar sauce', 'béarnaise', 'bearnaise', 'mayonnaise', 'mayo', 'aioli', 'meringue', 'hollandaise',
      'brioche', 'challah', 'custard', 'waffle', 'fresh pasta', 'pancake', 'meatball',
    ],
    not: [],
    examples: ['egg whites', 'yolks', 'egg noodles'],
  },
  {
    id: 'wheat', label: 'wheat', plural: 'wheat',
    members: [
      'orecchiette', 'english muffin', 'rotelle', 'breadcrumb', 'fusilli', 'rotini', 'ziti', 'angel hair',
      'farfalle', 'bow tie', 'cavatappi', 'gemelli', 'ditalini', 'tagliatelle', 'pappardelle', 'vermicelli',
      'capellini', 'bucatini', 'cannelloni', 'manicotti', 'spaghettini', 'fettucine', 'baguette', 'flatbread',
      'puff pastry', 'phyllo', 'filo', 'wonton wrapper', 'dumpling wrapper', 'biscuit', 'ciabatta',
      'sourdough', 'focaccia', 'brioche', 'wheat', 'flour', 'bread', 'panko', 'crouton', 'cracker', 'pretzel',
      'croissant', 'bagel', 'bun', 'pita', 'naan', 'tortilla', 'dough', 'crust', 'stuffing', 'pasta',
      'spaghetti', 'macaroni', 'penne', 'linguine', 'fettuccine', 'rigatoni', 'lasagna', 'lasagne', 'ravioli',
      'tortellini', 'orzo', 'noodle', 'ramen', 'udon', 'couscous', 'bulgur', 'semolina', 'farro', 'spelt',
      'durum', 'einkorn', 'kamut', 'seitan',
    ],
    often: ['soy sauce', 'teriyaki', 'hoisin', 'ponzu', 'gravy', 'cornbread', 'gnocchi', 'waffle', 'cereal'],
    not: [
      'almond flour', 'coconut flour', 'rice flour', 'corn flour', 'oat flour', 'chickpea flour',
      'tapioca flour', 'corn tortilla', 'rice noodle', 'rice paper', 'potato flour', 'cassava flour',
      'buckwheat flour',
    ],
    examples: ['flour', 'bread', 'pasta', 'couscous'],
  },
  {
    id: 'soy', label: 'soy', plural: 'soy',
    members: [
      'soymilk', 'bean curd', 'liquid amino', 'textured vegetable protein', 'soy', 'soya', 'soybean', 'tofu',
      'tempeh', 'edamame', 'miso', 'natto', 'tamari', 'shoyu', 'tvp',
    ],
    often: ['kecap manis', 'oyster sauce', 'gochujang', 'teriyaki', 'hoisin', 'ponzu'],
    not: [],
    examples: ['soybeans', 'tofu', 'tempeh', 'miso'],
  },
  {
    id: 'fish', label: 'fish', plural: 'fish',
    members: [
      'imitation crab', 'crab stick', 'steelhead', 'monkfish', 'whitefish', 'branzino', 'grouper', 'swai',
      'ahi', 'hake', 'pike', 'orange roughy', 'rockfish', 'barramundi', 'turbot', 'whiting', 'skate',
      'pompano', 'sturgeon', 'dorado', 'kingfish', 'yellowtail', 'hamachi', 'unagi', 'tobiko', 'masago',
      'sashimi', 'fish', 'salmon', 'tuna', 'cod', 'tilapia', 'halibut', 'trout', 'anchovy', 'sardine',
      'mackerel', 'haddock', 'snapper', 'bass', 'catfish', 'herring', 'pollock', 'mahi', 'mahimahi',
      'swordfish', 'flounder', 'sole', 'perch', 'carp', 'eel', 'lox', 'roe', 'caviar', 'bonito', 'surimi',
    ],
    often: ['worcestershire', 'caesar', 'dashi', 'seafood', 'pad thai'],
    not: [],
    examples: ['salmon', 'tuna', 'cod', 'anchovies'],
  },
  {
    id: 'shellfish', label: 'shellfish', plural: 'shellfish',
    members: [
      'langostino', 'cuttlefish', 'shellfish', 'shrimp', 'prawn', 'scampi', 'crab', 'crabmeat', 'lobster',
      'crawfish', 'crayfish', 'langoustine', 'scallop', 'clam', 'mussel', 'oyster', 'squid', 'calamari',
      'octopus', 'abalone',
    ],
    often: ['red curry paste', 'oyster sauce', 'seafood', 'paella', 'gumbo', 'cioppino', 'bouillabaisse'],
    not: ['oyster cracker', 'oyster mushroom'],
    examples: ['shrimp', 'crab', 'lobster', 'scallops'],
  },
  {
    id: 'sesame', label: 'sesame', plural: 'sesame',
    members: ['sesame', 'tahini', 'tehina', 'halva', 'halvah', 'gomasio', 'benne'],
    often: [
      'zaatar', 'za atar', 'furikake', 'dukkah', 'everything but the bagel', 'hummus', 'baba ghanoush',
      'everything bagel',
    ],
    not: [],
    examples: ['sesame seeds', 'sesame oil', 'tahini'],
  },
  {
    id: 'olive', label: 'olive', plural: 'olives',
    members: ['olive', 'kalamata', 'castelvetrano'],
    often: ['tapenade', 'puttanesca'],
    not: ['olive oil'],
    examples: ['green olives', 'black olives', 'kalamata'],
  },
  {
    id: 'onion', label: 'onion', plural: 'onions',
    members: ['onion', 'shallot', 'scallion'],
    often: [],
    not: ['onion powder', 'onion salt'],
    examples: ['onions', 'shallots', 'scallions'],
  },
  {
    id: 'pepper', label: 'pepper', plural: 'peppers',
    members: [
      'chile', 'green chili', 'red chili', 'bell pepper', 'chili pepper', 'chile pepper', 'hot pepper',
      'sweet pepper', 'banana pepper', 'red pepper', 'green pepper', 'yellow pepper', 'orange pepper',
      'cayenne pepper', 'jalapeno', 'jalapeño', 'serrano', 'habanero', 'poblano', 'anaheim', 'pepperoncini',
      'capsicum',
    ],
    often: [
      'hot sauce', 'sriracha', 'chili powder', 'paprika', 'cayenne', 'harissa', 'chili sauce', 'chili paste',
      'sambal',
    ],
    not: ['black pepper', 'white pepper', 'ground pepper', 'salt and pepper', 'pepper jack'],
    examples: ['bell peppers', 'jalapeños', 'chili peppers'],
  },
  {
    id: 'tomato', label: 'tomato', plural: 'tomatoes',
    members: ['tomato'],
    often: [
      'marinara', 'ketchup', 'passata', 'pizza sauce', 'salsa', 'bolognese', 'pomodoro', 'arrabbiata',
      'shakshuka',
    ],
    not: [],
    examples: ['tomatoes', 'cherry tomatoes', 'tomato sauce'],
  },
  {
    id: 'cilantro', label: 'cilantro', plural: 'cilantro',
    members: ['cilantro', 'coriander leaf', 'chinese parsley'],
    often: ['pico de gallo', 'salsa'],
    not: [],
    examples: ['cilantro', 'coriander leaves', 'chinese parsley'],
  },
  {
    id: 'bean', label: 'bean', plural: 'beans',
    members: ['bean', 'cannellini', 'pinto', 'borlotti'],
    often: [],
    not: [
      'bean curd', 'green bean', 'string bean', 'vanilla bean', 'coffee bean', 'bean sprout', 'cocoa bean',
      'jelly bean',
    ],
    examples: ['black beans', 'kidney beans', 'pinto beans'],
  },
  {
    // Its own family so a chickpea allergy keeps other beans; a typed "beans" covers both (see WIDER).
    id: 'chickpea', label: 'chickpea', plural: 'chickpeas',
    members: ['chickpea', 'chick pea', 'garbanzo', 'chana', 'besan', 'gram flour', 'hummus', 'houmous', 'falafel'],
    often: [],
    not: [],
    examples: ['chickpeas', 'garbanzo beans', 'hummus'],
  },
  {
    id: 'mustard', label: 'mustard', plural: 'mustard',
    members: ['mustard', 'dijon'],
    often: ['piccalilli', 'remoulade', 'rémoulade'],
    not: [],
    examples: ['mustard', 'dijon', 'mustard seeds'],
  },
];

export const COMMON_ALLERGENS: readonly string[] = [
  'peanuts', 'tree nuts', 'milk', 'eggs', 'wheat', 'soy', 'fish', 'shellfish', 'sesame',
];

/** Trimmed, single-spaced, lower case; null if nothing is left or it is over 40 characters. */
export function cleanFood(typed: string): string | null {
  const s = typed.trim().replace(/\s+/g, ' ').toLowerCase();
  return s.length === 0 || s.length > 40 ? null : s;
}

const key = (s: string): string => words(s).join(' ');

interface Compiled {
  family: Family;
  names: Set<string>;
  memberKeys: Set<string>;
  not: string[][];
  often: string[][];
  members: string[][];
}

const byLength = (a: string[], b: string[]): number => b.length - a.length;

const COMPILED: readonly Compiled[] = FAMILIES.map((family) => ({
  family,
  names: new Set([key(family.plural), key(family.label)]),
  memberKeys: new Set(family.members.map(key)),
  not: family.not.map(words).sort(byLength),
  often: family.often.map(words).sort(byLength),
  members: family.members.map(words).sort(byLength),
}));

/** The family a food names: its plural or label always, a single member only when `wide`. */
function stand(food: string, wide: boolean): Compiled | null {
  const k = key(food);
  if (!k) return null;
  return COMPILED.find((c) => c.names.has(k) || (wide && c.memberKeys.has(k))) ?? null;
}

const ALLERGEN_IDS: readonly string[] = [
  'peanut', 'tree_nut', 'milk', 'egg', 'wheat', 'soy', 'fish', 'shellfish', 'sesame', 'mustard', 'bean', 'chickpea',
];

// Phrases that are not a family's food when typed as an allergy, on top of its `not` ("soy beans" is soy only).
const TYPED_NOT: Readonly<Record<string, readonly string[]>> = {
  bean: ['soy bean', 'soya bean'],
};

// How each alias reads in an allergy head ("Legumes allergy"). Keyed like ALIASES.
const ALIAS_WORDS: Readonly<Record<string, string>> = {
  dairy: 'dairy', 'shell fish': 'shellfish', seafood: 'seafood', treenut: 'tree nuts', gluten: 'gluten',
  legume: 'legumes', pulse: 'pulses',
};

// Typed allergies that are not a family name. Keyed by the singular words.
const ALIASES: Readonly<Record<string, readonly string[]>> = {
  dairy: ['milk'],
  'shell fish': ['shellfish'],
  seafood: ['fish', 'shellfish'],
  treenut: ['tree_nut'],
  gluten: ['wheat'],
  legume: ['bean', 'chickpea', 'peanut', 'soy'],
  pulse: ['bean', 'chickpea', 'peanut', 'soy'],
};

// Foods that count as an extra for one typed allergy only, matched as exact words.
const EXTRAS: Readonly<Record<string, readonly string[]>> = {
  gluten: ['barley', 'rye', 'malt', 'spelt', 'triticale', 'beer'],
  legume: ['lentil', 'dal', 'dhal', 'pea', 'green bean', 'string bean', 'bean sprout', 'lupin', 'lupine', 'fava'],
  pulse: ['lentil', 'dal', 'dhal', 'pea', 'green bean', 'string bean', 'bean sprout', 'lupin', 'lupine', 'fava'],
};

// Many families say "nuts" when they mean peanuts too, so a bare "nut" typed as an allergy ("nuts", "nuts and
// dairy", "mixed nuts") stands for tree nuts and peanuts. A word that names one kind ("tree nuts", "cashew nuts",
// "pine nuts") keeps it to that kind.
const NUT_NAMERS: ReadonlySet<string> = new Set([
  'tree',
  ...FAMILIES.filter((f) => f.id === 'tree_nut' || f.id === 'peanut')
    .flatMap((f) => f.members.map(words))
    .filter((w) => w.length === 1 || w[w.length - 1] === 'nut')
    .map((w) => w[0])
    .filter((w) => w !== 'nut' && w !== 'mixed'),
]);

/** Where the first bare "nut" sits in the typed words, or -1. */
const bareNutAt = (typed: string[]): number =>
  typed.findIndex((w, i) => w === 'nut' && (i === 0 || !NUT_NAMERS.has(typed[i - 1])));

// A typed allergy word that covers more than the family it names, when it stands on its own: first, or after a
// joining word ("beans", "eggs and beans"), not after a word that names one kind ("black beans"). Keyed by the
// singular word.
const WIDER: Readonly<Record<string, { ids: readonly string[]; word: string }>> = {
  bean: { ids: ['bean', 'chickpea'], word: 'beans' },
};
const JOINERS: ReadonlySet<string> = new Set(['and', 'or', 'all', 'no', 'any']);

/** Positions of WIDER words standing on their own. */
const widerAt = (typed: string[]): number[] =>
  typed.flatMap((w, i) => (Object.hasOwn(WIDER, w) && (i === 0 || JOINERS.has(typed[i - 1])) ? [i] : []));

const compiledById = (id: string): Compiled => COMPILED.find((c) => c.family.id === id) as Compiled;

interface Typed {
  families: Compiled[];
  extras: string[][];
  viaAlias: boolean; // an alias with extras of its own was used ("gluten")
  parts: AllergyPart[]; // what it names, in typed order and family wording: eggs, dairy
}

/** One thing a typed allergy names, in family wording ('nuts', 'dairy', 'tree nuts'), and the families it covers. */
export interface AllergyPart {
  word: string;
  ids: string[];
}

/**
 * For an allergy typed in the wide reading that names no family ("cashew nuts", "all dairy", "gluten and dairy"):
 * every alias in it (longest first, so "shell fish" is never "fish"), a bare "nut" or a WIDER word, then every
 * allergen family whose name or member sits inside it as whole words, after that family's `not` phrases are
 * blanked ("almond milk" is a tree nut, not milk).
 */
function typedFamilies(food: string): Typed {
  const typed = words(food);
  const taken = typed.map(() => false);
  const families: Compiled[] = [];
  const extras: string[][] = [];
  const named = new Set<Compiled>(); // families a part already names
  const parts: (AllergyPart & { at: number })[] = [];
  let viaAlias = false;
  const add = (c: Compiled): void => { if (!families.includes(c)) families.push(c); };
  const name = (at: number, word: string, ids: readonly string[]): void => {
    parts.push({ at, word, ids: [...ids] });
    for (const id of ids) { const c = compiledById(id); add(c); named.add(c); }
  };
  const aliases = Object.keys(ALIASES)
    .map((k) => ({ k, phrase: k.split(' ') }))
    .sort((a, b) => byLength(a.phrase, b.phrase));
  for (const { k, phrase } of aliases) {
    const at = findPhrase(typed, phrase, taken);
    if (at.length === 0) continue;
    for (const start of at) for (let i = 0; i < phrase.length; i++) taken[start + i] = true;
    name(at[0], ALIAS_WORDS[k] ?? k, ALIASES[k]);
    for (const e of EXTRAS[k] ?? []) { extras.push(words(e)); viaAlias = true; }
  }
  const nutAt = bareNutAt(typed);
  if (nutAt >= 0) name(nutAt, 'nuts', ['tree_nut', 'peanut']);
  for (const i of widerAt(typed)) name(i, WIDER[typed[i]].word, WIDER[typed[i]].ids);
  for (const id of ALLERGEN_IDS) {
    const c = compiledById(id);
    const blank = [...taken];
    for (const phrase of [...c.not, ...(TYPED_NOT[id] ?? []).map(words)]) {
      for (const start of findPhrase(typed, phrase, blank)) {
        for (let k = 0; k < phrase.length; k++) blank[start + k] = true;
      }
    }
    const names = [c.family.plural, c.family.label].map(words);
    const at = [...names, ...c.members].flatMap((phrase) => findPhrase(typed, phrase, blank));
    if (at.length === 0) continue;
    add(c);
    if (!named.has(c)) { named.add(c); parts.push({ at: Math.min(...at), word: c.family.plural, ids: [id] }); }
  }
  families.sort((x, y) => ALLERGEN_IDS.indexOf(x.family.id) - ALLERGEN_IDS.indexOf(y.family.id));
  const ordered = parts.sort((a, b) => a.at - b.at).map(({ word, ids }) => ({ word, ids }));
  return { families, extras, viaAlias, parts: ordered };
}

/** `stand`, except that an allergy (wide) with a bare "nut" or a WIDER word goes to `typedFamilies`. */
const standTyped = (food: string, wide: boolean): Compiled | null =>
  (wide && (bareNutAt(words(food)) >= 0 || widerAt(words(food)).length > 0) ? null : stand(food, wide));

/**
 * What a typed allergy names, in family wording and typed order, for its heading: "Nuts!" is [nuts],
 * "eggs and dairy" is ['eggs', 'dairy'], "almonds" is ['tree nuts']. Empty when it names no family.
 */
export function allergyParts(food: string): AllergyPart[] {
  const c = standTyped(food, true);
  return c ? [{ word: c.family.plural, ids: [c.family.id] }] : typedFamilies(food).parts;
}

/** The family a food belongs to by any of its names: plural, label or member, singular or plural. */
export function familyFor(food: string): Family | null {
  return (stand(food, true) ?? typedFamilies(food).families[0] ?? null)?.family ?? null;
}

/**
 * Every family a food stands for: one for a family name or (wide) a member, several for a typed phrase like
 * "eggs and dairy". `viaAlias` is true when the food reached its families through an alias that brings extra
 * foods of its own ("gluten": barley, rye), so callers keep the typed word.
 */
export function familiesFor(food: string, opts?: { wide?: boolean }): { families: Family[]; viaAlias: boolean } {
  const wide = opts?.wide === true;
  const c = standTyped(food, wide);
  if (c) return { families: [c.family], viaAlias: false };
  if (!wide) return { families: [], viaAlias: false };
  const t = typedFamilies(food);
  return { families: t.families.map((x) => x.family), viaAlias: t.viaAlias };
}

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

const covers = (f: Family): string => `${capital(f.plural)} covers ${f.examples.join(', ')} and the rest.`;

/** "Mushrooms covers cremini, portobello, shiitake and the rest.", or null if the food names no family. */
export function coversLine(food: string, opts?: { wide?: boolean }): string | null {
  const wide = opts?.wide === true;
  const c = standTyped(food, wide);
  if (c) return covers(c.family);
  const typed = wide ? typedFamilies(food).families : [];
  return typed.length > 0 ? typed.map((t) => covers(t.family)).join(' ') : null;
}

export interface FoodHit {
  found: string; // the ingredient's own words that matched, as written, lower case
  often: boolean;
}

/** Start positions where `phrase` sits in `tokens` as consecutive words, none of them already taken. */
function findPhrase(tokens: string[], phrase: string[], taken: boolean[]): number[] {
  const at: number[] = [];
  if (phrase.length === 0) return at;
  for (let i = 0; i + phrase.length <= tokens.length; i++) {
    if (phrase.every((w, k) => tokens[i + k] === w && !taken[i + k])) at.push(i);
  }
  return at;
}

/** The longest run of neighbouring marked positions, as written (the first one on a tie). */
function longestRun(raw: string[], marked: boolean[]): string {
  let best: [number, number] = [0, 0];
  for (let i = 0; i < marked.length; ) {
    if (!marked[i]) { i++; continue; }
    let j = i;
    while (j < marked.length && marked[j]) j++;
    if (j - i > best[1] - best[0]) best = [i, j];
    i = j;
  }
  return raw.slice(best[0], best[1]).join(' ');
}

// A word before "or" that makes the food after it a plain one ("whole or oat milk", "all-purpose or almond flour").
// "low-fat" and "cow's" reach us as "fat" and "s". A number or percentage before "or" ("2% or oat milk") is
// turned into "regular" first, because rawWords drops digits.
const OR_KEEPS: ReadonlySet<string> = new Set([
  'whole', 'skim', 'fat', 'nonfat', 'lowfat', 'dairy', 'regular', 'cow', 's', 'plain', 'purpose', 'white', 'wheat',
]);
const NUMBER_BEFORE_OR = /\d+(?:[.,/]\d+)?\s*%?\s+or\s/g;

function matchExact(raw: string[], tokens: string[], phrase: string[]): FoodHit | null {
  const marked = tokens.map(() => false);
  for (const start of findPhrase(tokens, phrase, marked)) {
    for (let k = 0; k < phrase.length; k++) marked[start + k] = true;
  }
  return marked.some(Boolean) ? { found: longestRun(raw, marked), often: false } : null;
}

function matchFamily(c: Compiled, raw: string[], tokens: string[]): FoodHit | null {
  const marked = tokens.map(() => false);
  const taken = tokens.map(() => false);
  for (const phrase of c.not) {
    for (const start of findPhrase(tokens, phrase, taken)) {
      // "whole or oat milk": the plain-food word before "or" means the last word of the phrase still counts.
      const keep = phrase.length > 1 && tokens[start - 1] === 'or' && OR_KEEPS.has(tokens[start - 2]) ? 1 : 0;
      for (let k = 0; k < phrase.length - keep; k++) taken[start + k] = true;
    }
  }
  const oftenMarked = tokens.map(() => false);
  for (const phrase of c.often) {
    for (const start of findPhrase(tokens, phrase, taken)) {
      for (let k = 0; k < phrase.length; k++) { taken[start + k] = true; oftenMarked[start + k] = true; }
    }
  }
  for (const phrase of c.members) {
    for (const start of findPhrase(tokens, phrase, taken)) {
      for (let k = 0; k < phrase.length; k++) { taken[start + k] = true; marked[start + k] = true; }
    }
  }
  if (marked.some(Boolean)) return { found: longestRun(raw, marked), often: false };
  if (oftenMarked.some(Boolean)) return { found: longestRun(raw, oftenMarked), often: true };
  return null;
}

/**
 * Does this ingredient line hold the food? Whole words only, singular or plural.
 * A food that names a family (see `stand`) is read as the whole family. Any other food is matched as typed, and
 * in the wide reading also as every allergen family it mentions ("cashew nuts" is a tree nut).
 */
export function matchFood(food: string, ingredient: string, opts?: { wide?: boolean }): FoodHit | null {
  const wide = opts?.wide === true;
  const raw = rawWords(ingredient.replace(NUMBER_BEFORE_OR, 'regular or '));
  const tokens = raw.map(singular);
  const c = standTyped(food, wide);
  if (c) return matchFamily(c, raw, tokens);

  const typed = words(food);
  const hits: (FoodHit | null)[] = [];
  if (wide) {
    const inside = typedFamilies(food);
    for (const t of inside.families) hits.push(matchFamily(t, raw, tokens));
    for (const extra of inside.extras) hits.push(matchExact(raw, tokens, extra));
  }
  // A word that names a family on its own ("beans", "nuts") is read only through its families, so their `not`
  // phrases hold ("green beans", "water chestnuts").
  if (!wide || stand(food, wide) === null) hits.push(matchExact(raw, tokens, typed));
  // A real food beats "often has"; then the longest words as written; then the first.
  const real = hits.filter((h): h is FoodHit => h !== null);
  const rank = (h: FoodHit): number => (h.often ? 0 : 1000) + h.found.split(' ').length;
  return real.reduce<FoodHit | null>((best, h) => (best === null || rank(h) > rank(best) ? h : best), null);
}

// Swap ideas exist only for foods that are not allergens: an allergy is never offered a swap.
const SWAPS: Readonly<Record<string, readonly SwapIdea[]>> = {
  mushroom: [
    { canonical: 'zucchini', amountPerServing: 0.25, unit: 'each', role: 'produce' },
    { canonical: 'white beans', amountPerServing: 0.25, unit: 'cup', role: 'veg_protein' },
    { canonical: 'carrots', amountPerServing: 0.5, unit: 'each', role: 'produce' },
  ],
  olive: [{ canonical: 'capers', amountPerServing: 0.5, unit: 'tbsp', role: 'pantry' }],
  onion: [{ canonical: 'celery', amountPerServing: 0.5, unit: 'each', role: 'produce' }],
  pepper: [{ canonical: 'zucchini', amountPerServing: 0.25, unit: 'each', role: 'produce' }],
  tomato: [{ canonical: 'carrots', amountPerServing: 0.5, unit: 'each', role: 'produce' }],
  cilantro: [{ canonical: 'parsley', amountPerServing: 0.1, unit: 'bunch', role: 'produce' }],
  bean: [{ canonical: 'lentils', amountPerServing: 0.25, unit: 'cup', role: 'veg_protein' }],
};

/** Up to three things to put in instead; none for an allergen or a food outside the table. */
export function swapIdeas(food: string): SwapIdea[] {
  const family = familyFor(food);
  return (family ? (SWAPS[family.id] ?? []) : []).slice(0, 3).map((s) => ({ ...s }));
}
