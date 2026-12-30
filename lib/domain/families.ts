import type { SwapIdea } from './types';
import { rawWords, singular, words } from './words';

export interface Family {
  id: string; // 'tree_nut'
  label: string; // 'tree nut'
  plural: string; // 'tree nuts'
  members: string[]; // foods that are it: 'almond', 'pine nut'
  often: string[]; // prepared foods that usually contain it: 'pesto'
  not: string[]; // phrases that look like it but are not: 'water chestnut', 'coconut milk'
  dislikeOnlyNot?: string[]; // like `not`, for a won't-eat only: an allergy still counts them ('onion powder')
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
      'filbert', 'macadamia', 'brazil nut', 'pine nut', 'pignoli', 'chestnut', 'mixed nut', 'treenut', 'pinoli',
      'pinon', 'piñon',
    ],
    often: [
      'amaretti', 'pesto', 'marzipan', 'frangipane', 'amaretto', 'nutella', 'praline', 'nougat', 'baklava',
      'granola', 'trail mix', 'macaron', 'gianduja', 'nut butter', 'nut milk', 'nut flour', 'nut meal',
      'korma', 'romesco', 'dukkah', 'muesli', 'biscotti', 'mole', 'kung pao',
    ],
    not: ['water chestnut'],
    examples: ['almonds', 'walnuts', 'pecans', 'cashews'],
  },
  {
    id: 'peanut', label: 'peanut', plural: 'peanuts',
    members: ['peanut', 'groundnut'],
    often: [
      'nut', 'satay', 'trail mix', 'mixed nut', 'nut butter', 'pad thai', 'kung pao', 'mole', 'granola bar', 'pb',
      'massaman', 'dan dan', 'gado gado', 'chili crisp', 'granola', 'energy bar', 'protein bar',
    ],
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
      'crème fraîche', 'dairy',
    ],
    often: [
      'tzatziki', 'alfredo', 'ranch', 'caramel', 'custard', 'pudding', 'bechamel', 'béchamel', 'creamer', 'waffle',
      'pesto', 'chocolate chip', 'white chocolate', 'pizza', 'lasagna', 'lasagne', 'quesadilla', 'mac and cheese',
      'mac cheese', 'mac n cheese', 'macaroni and cheese', 'mashed potato', 'cheesecake', 'cheeseburger', 'milkshake',
      'chocolate', 'hot cocoa', 'hot chocolate', 'frosting', 'gelato', 'chowder', 'tikka masala', 'caesar', 'nutella',
      'eggnog', 'whipped topping', 'cheesy', 'creamed', 'naan', 'croissant', 'pancake', 'french toast', 'cookie',
    ],
    not: [
      'pizza sauce', 'pizza dough', 'lasagna noodle', 'lasagne noodle', 'lasagna sheet', 'bean curd', 'swiss chard', 'romano bean', 'cashew cream', 'cacao butter', 'coconut milk',
      'almond milk', 'oat milk', 'soy milk', 'rice milk', 'cashew milk', 'coconut cream', 'peanut butter',
      'almond butter', 'cashew butter', 'sunflower butter', 'nut butter', 'apple butter', 'cocoa butter',
      'butter lettuce', 'butter bean', 'cream of tartar', 'coconut butter', 'shea butter', 'cream of coconut',
      'coconut yogurt', 'creamed coconut',
    ],
    examples: ['cheese', 'butter', 'yogurt', 'cream'],
  },
  {
    id: 'egg', label: 'egg', plural: 'eggs',
    members: ['egg', 'eggnog', 'yolk', 'albumin', 'albumen'],
    often: [
      'tartar sauce', 'béarnaise', 'bearnaise', 'mayonnaise', 'mayo', 'aioli', 'meringue', 'hollandaise',
      'brioche', 'challah', 'custard', 'waffle', 'fresh pasta', 'pancake', 'meatball', 'french toast', 'quiche',
      'frittata', 'omelet', 'omelette', 'cookie', 'cake', 'muffin', 'cupcake', 'donut', 'doughnut', 'crepe', 'cornbread',
      'caesar', 'ranch', 'miracle whip', 'potato salad', 'coleslaw', 'tuna salad', 'egg salad', 'carbonara', 'ravioli',
      'gnocchi', 'meatloaf', 'nugget', 'breaded', 'fried rice', 'pad thai', 'lasagna', 'lasagne',
      'imitation crab', 'crab stick', 'surimi', 'krab',
    ],
    not: ['rice cake', 'lasagna noodle', 'lasagne noodle', 'lasagna sheet'],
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
      'durum', 'einkorn', 'kamut', 'seitan', 'gluten', 'triticale', 'matzo', 'matzah', 'challah', 'pancake',
      'shortbread', 'gingerbread', 'breadstick', 'soba',
    ],
    often: [
      'soy sauce', 'teriyaki', 'hoisin', 'ponzu', 'gravy', 'cornbread', 'gnocchi', 'waffle', 'cereal', 'pizza', 'cookie',
      'cake', 'muffin', 'cupcake', 'donut', 'doughnut', 'brownie', 'nugget', 'breaded', 'battered', 'chicken tender',
      'chicken finger', 'fish stick', 'corn dog', 'mac and cheese', 'mac cheese', 'mac n cheese', 'macaroni and cheese',
      'dumpling', 'potsticker', 'gyoza', 'egg roll', 'spring roll', 'wonton', 'lo mein', 'chow mein', 'roll', 'toast',
      'french toast', 'sandwich', 'burrito', 'quesadilla', 'pastry', 'meatball', 'meatloaf', 'oyster sauce',
      'cream of mushroom', 'cream of chicken', 'crepe', 'imitation crab', 'crab stick', 'surimi', 'krab',
    ],
    not: [
      'rice cake', 'pizza sauce',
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
      'tempeh', 'edamame', 'miso', 'natto', 'tamari', 'shoyu', 'tvp', 'soynut', 'hydrolyzed vegetable protein',
      'doenjang', 'yuba',
    ],
    often: [
      'kecap manis', 'oyster sauce', 'gochujang', 'teriyaki', 'hoisin', 'ponzu', 'stir fry sauce', 'korean bbq',
      'bulgogi', 'black bean sauce', 'doubanjiang', 'eel sauce', 'dumpling sauce', 'veggie burger', 'impossible burger',
      'fried rice', 'lo mein', 'instant ramen',
    ],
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
      'albacore', 'sockeye', 'coho', 'chinook', 'lingcod', 'sablefish', 'walleye', 'kipper', 'tunafish', 'codfish',
      'nam pla', 'nuoc mam', 'skipjack', 'yellowfin', 'smelt', 'basa', 'krab', 'bluefish', 'redfish',
    ],
    often: [
      'worcestershire', 'caesar', 'dashi', 'seafood', 'pad thai', 'kimchi', 'puttanesca', 'tapenade', 'green goddess',
      'sushi', 'poke', 'ceviche', 'california roll', 'miso soup', 'tom yum', 'curry paste', 'furikake',
    ],
    not: [],
    examples: ['salmon', 'tuna', 'cod', 'anchovies'],
  },
  {
    id: 'shellfish', label: 'shellfish', plural: 'shellfish',
    members: [
      'langostino', 'cuttlefish', 'shellfish', 'shrimp', 'prawn', 'scampi', 'crab', 'crabmeat', 'lobster',
      'crawfish', 'crayfish', 'langoustine', 'scallop', 'clam', 'mussel', 'oyster', 'squid', 'calamari',
      'octopus', 'abalone', 'dungeness', 'geoduck', 'clamato', 'escargot', 'snail', 'conch', 'whelk', 'cockle',
    ],
    often: [
      'red curry paste', 'oyster sauce', 'seafood', 'paella', 'gumbo', 'cioppino', 'bouillabaisse', 'kimchi',
      'curry paste', 'tom yum', 'pad thai', 'jambalaya', 'xo sauce', 'sambal', 'fried rice', 'egg roll', 'krab', 'sushi',
      'ceviche', 'nam pla', 'fish sauce',
    ],
    not: ['oyster cracker', 'oyster mushroom'],
    examples: ['shrimp', 'crab', 'lobster', 'scallops'],
  },
  {
    id: 'sesame', label: 'sesame', plural: 'sesame',
    members: ['sesame', 'tahini', 'tehina', 'halva', 'halvah', 'gomasio', 'benne', 'tahina', 'gomashio'],
    often: [
      'zaatar', 'za atar', 'furikake', 'dukkah', 'everything but the bagel', 'hummus', 'baba ghanoush',
      'everything bagel', 'falafel', 'burger bun', 'hamburger bun', 'bagel', 'baba ganoush', 'baba ganouj',
      'baba ghanouj', 'everything seasoning', 'hoisin', 'teriyaki', 'chili crisp', 'seaweed snack', 'sushi', 'poke',
      'bibimbap', 'korean bbq', 'bulgogi', 'asian dressing', 'goddess dressing', 'togarashi', 'dan dan', 'general tso',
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
    not: [],
    dislikeOnlyNot: ['onion powder', 'onion salt'],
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
      'sambal', 'pepper jack',
    ],
    not: ['black pepper', 'white pepper', 'ground pepper', 'salt and pepper'],
    dislikeOnlyNot: ['pepper jack'],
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
  not: string[][]; // for an allergy
  notDislike: string[][]; // for a won't-eat: `not` and `dislikeOnlyNot`
  members: string[][];
  phrases: { phrase: string[]; often: boolean }[]; // often and members together, for matching
}

const byLength = (a: string[], b: string[]): number => b.length - a.length;

const COMPILED: readonly Compiled[] = FAMILIES.map((family) => ({
  family,
  names: new Set([key(family.plural), key(family.label)]),
  memberKeys: new Set(family.members.map(key)),
  not: family.not.map(words).sort(byLength),
  notDislike: [...family.not, ...(family.dislikeOnlyNot ?? [])].map(words).sort(byLength),
  members: family.members.map(words).sort(byLength),
  phrases: [
    ...family.often.map((p) => ({ phrase: words(p), often: true })),
    ...family.members.map((p) => ({ phrase: words(p), often: false })),
  ].sort((a, b) => byLength(a.phrase, b.phrase)),
}));

/** The family a food names: its plural or label always, a single member only when `wide` (never an alias). */
function stand(food: string, wide: boolean): Compiled | null {
  const k = key(food);
  if (!k) return null;
  return COMPILED.find((c) => c.names.has(k) || (wide && c.memberKeys.has(k) && !Object.hasOwn(ALIASES, k))) ?? null;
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
  legume: 'legumes', pulse: 'pulses', celiac: 'gluten', coeliac: 'gluten', crustacean: 'shellfish',
  mollusc: 'shellfish', mollusk: 'shellfish', corn: 'corn', pork: 'pork',
};

// Typed allergies that are not a family name. Keyed by the singular words. Corn and pork have no family: their
// foods are EXTRAS, so a won't-eat "corn" stays the exact word.
const ALIASES: Readonly<Record<string, readonly string[]>> = {
  dairy: ['milk'],
  'shell fish': ['shellfish'],
  seafood: ['fish', 'shellfish'],
  treenut: ['tree_nut'],
  gluten: ['wheat'],
  celiac: ['wheat'],
  coeliac: ['wheat'],
  crustacean: ['shellfish'],
  mollusc: ['shellfish'],
  mollusk: ['shellfish'],
  legume: ['bean', 'chickpea', 'peanut', 'soy'],
  pulse: ['bean', 'chickpea', 'peanut', 'soy'],
  corn: [],
  pork: [],
};

const GLUTEN_EXTRAS = ['barley', 'rye', 'malt', 'spelt', 'triticale', 'beer'];
const PULSE_EXTRAS = ['lentil', 'dal', 'dhal', 'pea', 'green bean', 'string bean', 'bean sprout', 'lupin', 'lupine', 'fava'];

// Foods that count as an extra for one typed allergy only, matched as exact words.
const EXTRAS: Readonly<Record<string, readonly string[]>> = {
  gluten: GLUTEN_EXTRAS,
  celiac: GLUTEN_EXTRAS,
  coeliac: GLUTEN_EXTRAS,
  legume: PULSE_EXTRAS,
  pulse: PULSE_EXTRAS,
  corn: [
    'corn', 'cornstarch', 'corn starch', 'cornmeal', 'corn meal', 'cornflour', 'corn flour', 'popcorn', 'polenta',
    'masa', 'masa harina', 'tortilla chip', 'corn tortilla', 'corn chip', 'grit', 'hominy', 'corn syrup', 'cornflake',
    'cornbread', 'corn dog', 'tamale', 'arepa',
  ],
  pork: ['pork', 'bacon', 'ham', 'prosciutto', 'pancetta', 'chorizo', 'lard', 'guanciale', 'carnitas'],
};

// The same, for foods that usually have it ("often").
// Oats have no gluten of their own, but unless the bag says gluten-free they are milled beside wheat.
const OATS = ['oat', 'oatmeal'];
const OFTEN_EXTRAS: Readonly<Record<string, readonly string[]>> = {
  gluten: OATS,
  celiac: OATS,
  coeliac: OATS,
  pork: ['sausage', 'pepperoni', 'salami', 'bratwurst', 'kielbasa', 'mortadella'],
};

// What an alias with no family covers, for its "covers" line.
const ALIAS_COVERS: Readonly<Record<string, string>> = {
  corn: 'Corn covers cornstarch, cornmeal, popcorn, polenta and the rest.',
  pork: 'Pork covers bacon, ham, sausage, chorizo and the rest.',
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

// Allergen families first, in their order, then the rest in table order ("garlic and onions" reaches onions).
const TYPED_ORDER: readonly Compiled[] = [
  ...ALLERGEN_IDS.map(compiledById),
  ...COMPILED.filter((c) => !ALLERGEN_IDS.includes(c.family.id)),
];

// Prepared foods of two words or more, and the families that usually have them, in TYPED_ORDER.
const DISH_IDS: Readonly<Record<string, string[]>> = Object.fromEntries(
  [...new Set(FAMILIES.flatMap((f) => f.often.map(key)).filter((k) => k.includes(' ')))].map((k) => [
    k,
    TYPED_ORDER.filter((c) => c.family.often.some((o) => key(o) === k)).map((c) => c.family.id),
  ]),
);

interface Typed {
  families: Compiled[];
  extras: string[][];
  oftenExtras: string[][];
  viaAlias: boolean; // an alias with extras of its own was used ("gluten")
  aliases: string[]; // the alias keys found, in table order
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
 * family whose name or member sits inside it as whole words, after that family's `not` phrases are blanked
 * ("almond milk" is a tree nut, not milk). `every` false keeps to the allergen families.
 */
function typedFamilies(food: string, every = true): Typed {
  const memo = `${every ? 1 : 0}|${food}`;
  const seen = TYPED.get(memo);
  if (seen) return seen;
  const t = readTyped(food, every);
  if (TYPED.size > 500) TYPED.clear();
  TYPED.set(memo, t);
  return t;
}

const TYPED = new Map<string, Typed>();

function readTyped(food: string, every: boolean): Typed {
  const typed = words(food);
  const taken = typed.map(() => false);
  const families: Compiled[] = [];
  const extras: string[][] = [];
  const oftenExtras: string[][] = [];
  const found: string[] = [];
  const named = new Set<Compiled>(); // families a part already names
  const parts: (AllergyPart & { at: number })[] = [];
  let viaAlias = false;
  const add = (c: Compiled): void => { if (!families.includes(c)) families.push(c); };
  const name = (at: number, word: string, ids: readonly string[]): void => {
    parts.push({ at, word, ids: [...ids] });
    for (const id of ids) { const c = compiledById(id); add(c); named.add(c); }
  };
  // A dish typed with a joining word reads as itself and covers its families ("mac and cheese": milk, wheat).
  if (isJoinedDish(food)) {
    name(0, food.trim().replace(/\s+/g, ' ').toLowerCase(), DISH_IDS[key(food)]);
    typed.forEach((_, i) => { taken[i] = true; });
  }
  const aliases = Object.keys(ALIASES)
    .map((k) => ({ k, phrase: k.split(' ') }))
    .sort((a, b) => byLength(a.phrase, b.phrase));
  for (const { k, phrase } of aliases) {
    const at = findPhrase(typed, phrase, taken);
    if (at.length === 0) continue;
    for (const start of at) for (let i = 0; i < phrase.length; i++) taken[start + i] = true;
    name(at[0], ALIAS_WORDS[k] ?? k, ALIASES[k]);
    found.push(k);
    for (const e of EXTRAS[k] ?? []) { extras.push(words(e)); viaAlias = true; }
    for (const e of OFTEN_EXTRAS[k] ?? []) { oftenExtras.push(words(e)); viaAlias = true; }
  }
  const nutAt = bareNutAt(typed);
  if (nutAt >= 0) name(nutAt, 'nuts', ['tree_nut', 'peanut']);
  for (const i of widerAt(typed)) name(i, WIDER[typed[i]].word, WIDER[typed[i]].ids);
  for (const c of every ? TYPED_ORDER : ALLERGEN_IDS.map(compiledById)) {
    const id = c.family.id;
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
  families.sort((x, y) => TYPED_ORDER.indexOf(x) - TYPED_ORDER.indexOf(y));
  const ordered = parts.sort((a, b) => a.at - b.at).map(({ word, ids }) => ({ word, ids }));
  return { families, extras, oftenExtras, viaAlias, aliases: found, parts: ordered };
}

/** `stand`, except that an allergy (wide) with a bare "nut" or a WIDER word goes to `typedFamilies`. */
const standTyped = (food: string, wide: boolean): Compiled | null =>
  (wide && (bareNutAt(words(food)) >= 0 || widerAt(words(food)).length > 0) ? null : stand(food, wide));

// Words around an allergy that are not the food ("no kiwi", "kiwi allergy").
const FILLER: ReadonlySet<string> = new Set([
  'no', 'all', 'any', 'free', 'allergy', 'allergic', 'allergie', 'intolerance', 'intolerant', 'to', 'the', 'a', 'an',
  'severe', 'mild', 'product', 'contact', 'only', 'raw', 'cooked',
]);

const SEPARATORS = /[,;/&+\n]|\band\b|\bor\b/i;
const PUNCTUATION = /[,;/&+\n]/;
const JOINING_WORDS = /\band\b|\bor\b/i;

/** True when a typed text is a dish that holds a joining word or sign ("mac and cheese", "mac & cheese"). */
const isJoinedDish = (food: string): boolean => SEPARATORS.test(food) && Object.hasOwn(DISH_IDS, key(food));

/** "word and word": its own food (a family name or member, or a dish), so never split. */
const keepWhole = (food: string): boolean => stand(food, true) !== null || isJoinedDish(food);

const SPLITS = new Map<string, string[]>();

/**
 * The parts of a typed allergy box that holds several ("peanuts, kiwi", "garlic and onions"): split on commas,
 * "&", "/", ";", "+" and new lines, then on "and" and "or". A part that is a food on its own ("half and half",
 * "mac and cheese") stays whole. One part when it holds one.
 */
function splitTyped(food: string): string[] {
  const seen = SPLITS.get(food);
  if (seen) return seen;
  const has = (p: string): boolean => words(p).length > 0;
  let parts: string[];
  if (keepWhole(food)) {
    parts = [food];
  } else {
    parts = food.split(PUNCTUATION).map((p) => p.trim()).filter(has)
      .flatMap((chunk) => (keepWhole(chunk) ? [chunk] : chunk.split(JOINING_WORDS).map((p) => p.trim()).filter(has)));
    if (parts.length < 2) parts = [food];
  }
  if (SPLITS.size > 500) SPLITS.clear();
  SPLITS.set(food, parts);
  return parts;
}

/** A part's own food words, without the filler around it. */
const foodWords = (part: string): string[] => words(part).filter((w) => !FILLER.has(w));

/** The same, as written. */
const foodText = (part: string): string => rawWords(part).filter((w) => !FILLER.has(singular(w))).join(' ');

/** True when one part names nothing Basket knows: no family, alias, bare "nut", WIDER word or dish. */
const unknownPart = (part: string): boolean => {
  if (foodWords(part).length === 0 || standTyped(part, true)) return false;
  const t = typedFamilies(part);
  return t.families.length === 0 && t.aliases.length === 0;
};

/**
 * The parts of a typed allergy that Basket can't map to anything, as typed without filler: "kiwi" for
 * "peanuts, kiwi", and "kiwi" for "kiwi" too. Those are matched as their exact words only.
 */
export function unknownParts(food: string): string[] {
  return [...new Set(splitTyped(food).filter(unknownPart).map(foodText).filter(Boolean))];
}

/** True when a typed allergy names nothing Basket knows, in any part: a typo, or a food outside the table. */
export function checksNothing(food: string): boolean {
  return foodWords(food).length > 0 && splitTyped(food).every((p) => unknownPart(p) || foodWords(p).length === 0);
}

/**
 * What a typed allergy names, in family wording and typed order, for its heading: "Nuts!" is [nuts],
 * "eggs and dairy" is ['eggs', 'dairy'], "almonds" is ['tree nuts'], "peanuts, kiwi" is ['peanuts', 'kiwi'],
 * "mac and cheese" is itself. Empty when it names nothing at all.
 */
export function allergyParts(food: string): AllergyPart[] {
  const parts = splitTyped(food);
  if (parts.length > 1) {
    const out: AllergyPart[] = [];
    for (const part of parts) {
      const found = unknownPart(part) ? [{ word: foodText(part), ids: [] }] : allergyParts(part);
      for (const p of found) if (p.word && !out.some((o) => o.word === p.word)) out.push(p);
    }
    return out;
  }
  const c = standTyped(food, true);
  return c ? [{ word: c.family.plural, ids: [c.family.id] }] : typedFamilies(food).parts;
}

/** The family a food belongs to by any of its names: plural, label or member, singular or plural. */
export function familyFor(food: string): Family | null {
  return (stand(food, true) ?? typedFamilies(food, false).families[0] ?? null)?.family ?? null;
}

/**
 * Every family a food stands for: one for a family name or (wide) a member, several for a typed phrase like
 * "eggs and dairy", and for a box with several allergies the families of each part. `viaAlias` is true when the
 * food reached its families through an alias that brings extra foods of its own ("gluten": barley, rye), so
 * callers keep the typed word.
 */
export function familiesFor(food: string, opts?: { wide?: boolean }): { families: Family[]; viaAlias: boolean } {
  const wide = opts?.wide === true;
  const c = standTyped(food, wide);
  if (c) return { families: [c.family], viaAlias: false };
  if (!wide) return { families: [], viaAlias: false };
  const t = typedFamilies(food);
  const families = t.families.map((x) => x.family);
  let viaAlias = t.viaAlias;
  const parts = splitTyped(food);
  if (parts.length > 1) {
    for (const part of parts) {
      const r = familiesFor(part, { wide: true });
      for (const f of r.families) if (!families.includes(f)) families.push(f);
      viaAlias ||= r.viaAlias;
    }
  }
  return { families, viaAlias };
}

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

const covers = (f: Family): string => `${capital(f.plural)} covers ${f.examples.join(', ')} and the rest.`;

/** "A", "A or B", "A, B or C". */
const joinOr = (list: string[]): string =>
  (list.length <= 1 ? list.join('') : `${list.slice(0, -1).join(', ')} or ${list[list.length - 1]}`);

/** The families and aliases one part covers, in order. */
function partCovers(part: string): { families: Family[]; aliases: string[] } {
  const c = standTyped(part, true);
  if (c) return { families: [c.family], aliases: [] };
  const t = typedFamilies(part);
  return { families: t.families.map((x) => x.family), aliases: t.aliases };
}

/**
 * "Mushrooms covers cremini, portobello, shiitake and the rest.", or null if the food names no family. Read as
 * an allergy, each typed part is spelled out, and a part Basket can't map says so ("Basket can't check kiwi").
 */
export function coversLine(food: string, opts?: { wide?: boolean }): string | null {
  const wide = opts?.wide === true;
  const c = standTyped(food, wide);
  if (c) return covers(c.family);
  if (!wide) return null;
  const families: Family[] = [];
  const aliases: string[] = [];
  const take = (r: { families: Family[]; aliases: string[] }): void => {
    for (const f of r.families) if (!families.includes(f)) families.push(f);
    for (const k of r.aliases) if (!aliases.includes(k)) aliases.push(k);
  };
  for (const part of splitTyped(food)) if (!unknownPart(part)) take(partCovers(part));
  take(partCovers(food)); // never less than the whole box names
  const unknown = unknownParts(food);
  const lines = [
    ...families.map(covers),
    ...aliases.flatMap((k) => (ALIAS_COVERS[k] ? [ALIAS_COVERS[k]] : [])),
    ...(unknown.length > 0 ? [`Basket can’t check ${joinOr(unknown)} for you. Check every label.`] : []),
  ];
  return lines.length > 0 ? lines.join(' ') : null;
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

function matchExact(raw: string[], tokens: string[], phrase: string[], often = false): FoodHit | null {
  const marked = tokens.map(() => false);
  for (const start of findPhrase(tokens, phrase, marked)) {
    for (let k = 0; k < phrase.length; k++) marked[start + k] = true;
  }
  return marked.some(Boolean) ? { found: longestRun(raw, marked), often } : null;
}

function matchFamily(c: Compiled, raw: string[], tokens: string[], wide: boolean): FoodHit | null {
  const marked = tokens.map(() => false);
  const taken = tokens.map(() => false);
  for (const phrase of wide ? c.not : c.notDislike) {
    for (const start of findPhrase(tokens, phrase, taken)) {
      // "whole or oat milk": the plain-food word before "or" means the last word of the phrase still counts.
      const keep = phrase.length > 1 && tokens[start - 1] === 'or' && OR_KEEPS.has(tokens[start - 2]) ? 1 : 0;
      for (let k = 0; k < phrase.length - keep; k++) taken[start + k] = true;
    }
  }
  const oftenMarked = tokens.map(() => false);
  // Longest phrase first, so "english muffin" is a member before "muffin" is an "often"; on a tie, "often" first.
  for (const { phrase, often } of c.phrases) {
    for (const start of findPhrase(tokens, phrase, taken)) {
      for (let k = 0; k < phrase.length; k++) { taken[start + k] = true; (often ? oftenMarked : marked)[start + k] = true; }
    }
  }
  if (marked.some(Boolean)) return { found: longestRun(raw, marked), often: false };
  if (oftenMarked.some(Boolean)) return { found: longestRun(raw, oftenMarked), often: true };
  return null;
}

/**
 * Does this ingredient line hold the food? Whole words only, singular or plural.
 * A food that names a family (see `stand`) is read as the whole family. Any other food is matched as typed, and
 * in the wide reading also as every family it mentions ("cashew nuts" is a tree nut) and as each part of a box
 * that holds several allergies ("peanuts, kiwi" is peanuts and the word kiwi).
 */
export function matchFood(food: string, ingredient: string, opts?: { wide?: boolean }): FoodHit | null {
  const wide = opts?.wide === true;
  const raw = rawWords(ingredient.replace(NUMBER_BEFORE_OR, 'regular or '));
  const tokens = raw.map(singular);
  const c = standTyped(food, wide);
  if (c) return matchFamily(c, raw, tokens, wide);

  const typed = words(food);
  const hits: (FoodHit | null)[] = [];
  if (wide) {
    const inside = typedFamilies(food);
    for (const t of inside.families) hits.push(matchFamily(t, raw, tokens, true));
    for (const extra of inside.extras) hits.push(matchExact(raw, tokens, extra));
    for (const extra of inside.oftenExtras) hits.push(matchExact(raw, tokens, extra, true));
    // Each part of a box with several allergies, on its own: "salt and pepper" is still peppers.
    const parts = splitTyped(food);
    if (parts.length > 1) for (const part of parts) hits.push(matchFood(part, ingredient, opts));
    for (const part of unknownParts(food)) hits.push(matchExact(raw, tokens, words(part)));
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
