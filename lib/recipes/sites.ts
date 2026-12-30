export const RECIPE_SITES: { domain: string; name: string }[] = [
  { domain: 'allrecipes.com', name: 'Allrecipes' },
  { domain: 'foodnetwork.com', name: 'Food Network' },
  { domain: 'seriouseats.com', name: 'Serious Eats' },
  { domain: 'simplyrecipes.com', name: 'Simply Recipes' },
  { domain: 'budgetbytes.com', name: 'Budget Bytes' },
  { domain: 'halfbakedharvest.com', name: 'Half Baked Harvest' },
  { domain: 'delish.com', name: 'Delish' },
  { domain: 'tasteofhome.com', name: 'Taste of Home' },
  { domain: 'eatingwell.com', name: 'EatingWell' },
  { domain: 'bonappetit.com', name: 'Bon Appétit' },
  { domain: 'epicurious.com', name: 'Epicurious' },
  { domain: 'thekitchn.com', name: 'The Kitchn' },
  { domain: 'food.com', name: 'Food.com' },
  { domain: 'loveandlemons.com', name: 'Love and Lemons' },
  { domain: 'cookieandkate.com', name: 'Cookie and Kate' },
  { domain: 'pinchofyum.com', name: 'Pinch of Yum' },
  { domain: 'recipetineats.com', name: 'RecipeTin Eats' },
  { domain: 'skinnytaste.com', name: 'Skinnytaste' },
  { domain: 'minimalistbaker.com', name: 'Minimalist Baker' },
  { domain: 'natashaskitchen.com', name: 'Natasha’s Kitchen' },
  { domain: 'damndelicious.net', name: 'Damn Delicious' },
  { domain: 'thewoksoflife.com', name: 'The Woks of Life' },
  { domain: 'spendwithpennies.com', name: 'Spend With Pennies' },
  { domain: 'cookingclassy.com', name: 'Cooking Classy' },
  { domain: 'gimmesomeoven.com', name: 'Gimme Some Oven' },
  { domain: 'onceuponachef.com', name: 'Once Upon a Chef' },
  { domain: 'sallysbakingaddiction.com', name: 'Sally’s Baking Addiction' },
  { domain: 'smittenkitchen.com', name: 'Smitten Kitchen' },
  { domain: 'bbcgoodfood.com', name: 'BBC Good Food' },
  { domain: 'kingarthurbaking.com', name: 'King Arthur Baking' },
  { domain: 'thepioneerwoman.com', name: 'The Pioneer Woman' },
  { domain: 'tasty.co', name: 'Tasty' },
  { domain: 'indianhealthyrecipes.com', name: 'Swasthi’s Recipes' },
  { domain: 'rainbowplantlife.com', name: 'Rainbow Plant Life' },
  { domain: 'ohsheglows.com', name: 'Oh She Glows' },
  { domain: 'feelgoodfoodie.net', name: 'Feel Good Foodie' },
  { domain: 'wellplated.com', name: 'Well Plated' },
  { domain: 'chelseasmessyapron.com', name: 'Chelsea’s Messy Apron' },
  { domain: 'twopeasandtheirpod.com', name: 'Two Peas & Their Pod' },
  { domain: 'themediterraneandish.com', name: 'The Mediterranean Dish' },
];

/** Never read for a recipe from the open web: social, video, shops, encyclopedias, and Spoonacular (its terms). */
const BLOCKED_HOSTS = [
  'pinterest.com', 'youtube.com', 'youtu.be', 'instagram.com', 'facebook.com', 'tiktok.com', 'reddit.com', 'x.com',
  'twitter.com', 'amazon.com', 'walmart.com', 'target.com', 'kroger.com', 'fredmeyer.com', 'spoonacular.com',
  'wikipedia.org', 'quora.com', 'medium.com',
];

/**
 * Trusted sites that refuse every request from a server (HTTP 403 on every read in the Dec 16 logs: Allrecipes 8 of 8,
 * Food Network 3 of 3, Food & Wine 2 of 2). Their pages are never read, so the search's page reads go to sites that
 * answer. They stay in RECIPE_SITES, which still names their links. Basket never disguises itself to get past a block.
 * Foodista, where many of Spoonacular's dinners live, answers HTTP 429 instead: 3 of 3 in the Dec 23 logs, and no
 * saved Foodista recipe's page has ever been read. Serious Eats (3 of 3) and EatingWell (2 of 2): 403, Dec 29 logs.
 */
const REFUSES_SERVERS = ['allrecipes.com', 'foodnetwork.com', 'foodandwine.com', 'foodista.com', 'seriouseats.com', 'eatingwell.com'];

/**
 * Sites Spoonacular often points to whose pages open but hold no recipe a program can read (every read in the Dec 29
 * logs: PinkWhen 4 of 4, Blogspot blogs 3 of 3, Afrolems 2 of 2). Reading them only makes the phone wait.
 */
const NO_RECIPE_CARDS = ['pinkwhen.com', 'blogspot.com', 'afrolems.com'];

const onList = (host: string, list: string[]): boolean => {
  const h = host.toLowerCase().replace(/\.$/, '');
  return list.some((d) => h === d || h.endsWith(`.${d}`));
};

/** True for a host that refuses server requests (an exact domain or a subdomain of it). */
export const refusesServers = (host: string): boolean => onList(host, REFUSES_SERVERS);

/** Why a page there is not worth reading, or null when it may be. */
export function givesNothing(host: string): 'blocks servers' | 'no recipe cards' | null {
  if (refusesServers(host)) return 'blocks servers';
  return onList(host, NO_RECIPE_CARDS) ? 'no recipe cards' : null;
}

/** True for a host on the never-read list (an exact domain or a subdomain of it). */
export const isBlockedHost = (host: string): boolean => onList(host, BLOCKED_HOSTS);

/** The site a host belongs to: an exact domain match or a subdomain of it. */
export function siteForHost(host: string): { domain: string; name: string } | null {
  const h = host.toLowerCase().replace(/\.$/, '');
  return RECIPE_SITES.find((s) => h === s.domain || h.endsWith(`.${s.domain}`)) ?? null;
}

/** The name to credit for a recipe link: the known site's name ("Budget Bytes"), else its host; null for no link. */
export function siteName(url: string | null): string | null {
  if (!url) return null;
  try {
    const host = new URL(url).hostname;
    return siteForHost(host)?.name ?? (host.replace(/^www\./, '') || null);
  } catch {
    return null;
  }
}
