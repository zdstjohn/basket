/**
 * A food's name as the list and the store search see it. A recipe line such as "125 g pancetta, cut into strips" or
 * "some parmesan to serve" must reach the list as "pancetta" / "parmesan": how it is cut or served is prep, never the
 * food. A name that is only prep ("into strips", "thinly sliced") is no food at all, and is dropped (null).
 */

const CUT_VERB = '(?:cut|sliced?|chopped?|diced?|torn|broken|cubed|halved|quartered|shaved)';
const SHAPE =
  '(?:strips?|cubes?|chunks?|pieces?|slices?|wedges?|rounds?|rings?|matchsticks?|dice|halves|half|quarters|ribbons?|' +
  'florets?|coins?|batons?|julienne|eighths?|thirds?|fourths?|sixths?|\\d+(?:st|nd|rd|th)s?|bite[- ]?sized?(?:\\s+pieces?)?)';

/** Phrases removed wherever they sit in a name. */
const PREP_PHRASES: RegExp[] = [
  // "cut into strips", "sliced into thin strips", "into 8ths", "in half"
  new RegExp(`\\b(?:${CUT_VERB}\\s+)?(?:up\\s+)?(?:in|into)\\s+(?:[\\w-]+\\s+){0,2}?${SHAPE}\\b`, 'gi'),
  /\b(?:to|for)\s+(?:the\s+)?(?:serve|serving|garnish|garnishing|taste|topping|top|dusting|drizzling)\b/gi,
  /\bas\s+(?:needed|desired|wanted)\b/gi,
  /\boptional\b/gi,
];

/** Words that, with nothing else, are no food. Words that are also foods or cuts ("half and half", "top round") are left out. */
const PREP_WORDS = new Set(
  (
    'cut cuts sliced slice slices chopped chop diced dice minced mince cubed cube cubes torn broken halved quartered shaved ' +
    'peeled trimmed grated shredded crumbled crushed melted softened divided drained rinsed mashed beaten ' +
    'thin thinly thick thickly fine finely rough roughly coarse coarsely freshly even evenly bite size sized small ' +
    'into in up of for to the a an and or with about more some few little handful bit ' +
    'strip strips chunk chunks piece pieces wedge wedges matchstick matchsticks ' +
    'julienne eighth eighths serve serving servings garnish garnishing taste topping optional needed as desired'
  ).split(' '),
);

const ORDINAL = /^\d+(?:st|nd|rd|th)s?$/;
const LEADING = /^(?:some|a\s+(?:little|few|handful\s+of|bit\s+of|pinch\s+of|splash\s+of)|a\s+few)\s+/i;

/** An amount left at the front of a name: ".5 oz. macaroni". Percentages ("2% milk") and counts of a kind ("80/20 beef") stay. */
const LEFT_AMOUNT = /^(?:\d+(?:[.,/]\d+)?|[.]\d+|[¼½¾⅓⅔])\s*(?:oz|ounces?|lbs?|pounds?|g|gr|grams?|kg|ml|cups?|tbsp|tsp|tablespoons?|teaspoons?)\.?\s+(?:of\s+)?/i;
/** "juice of 2 lemons": you buy the lemons. */
const JUICE_OF = /^(?:the\s+)?(?:juice|zest)(?:\s+(?:and|&)\s+(?:juice|zest))?\s+of\s+(?:an?\s+|\d+\s+|half\s+an?\s+)?/i;

/** Foods made only of words that read as prep: never dropped. */
const REAL_FOOD = /\bhalf[\s-]*(?:and|&|n)[\s-]*half\b/i;

const wordsOf = (s: string): string[] => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const onlyPrep = (s: string): boolean => !REAL_FOOD.test(s) && wordsOf(s).every((w) => PREP_WORDS.has(w) || ORDINAL.test(w));

/** The food in a line's name, in the case it was written, or null when the name holds only prep words. */
export function cleanFoodName(raw: string): string | null {
  let s = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
  for (const re of PREP_PHRASES) s = s.replace(re, ' ');
  s = s.replace(/,\s*(?=\()/g, ' ').replace(/\(\s*\)/g, ' '); // a bracket that held only prep; other bracketed words are kept as written
  s = s.trim().replace(LEFT_AMOUNT, '').replace(JUICE_OF, '').replace(LEADING, '').replace(/\s+/g, ' ');
  const parts = s
    .split(',')
    .map((p) => p.replace(LEADING, '').replace(/^[^\w(]+|[^\w)]+$/g, '').trim())
    .filter((p) => p !== '' && !onlyPrep(p));
  if (parts.length === 0) return null;
  const food = parts.join(', ').replace(/\s+(?:and|or|of|with)$/g, '').trim();
  return food === '' ? null : food;
}

type Line = { canonical: string; amount?: number; unit?: string };

const isSeasoning = (name: string): boolean =>
  /^(?:(?:kosher|sea|table|fine|coarse|ground|black|white|freshly|cracked)\s+)*(?:salt|pepper)(?:\s*(?:and|&)\s*(?:(?:ground|black|white|freshly|cracked)\s+)*pepper)?$/i.test(name);

/**
 * A line's name and amount said the way the kitchen says them. Recipe sites drop the word "cloves", so "8 garlic"
 * would read, and be bought, as 8 whole heads; and "4 servings salt" is salt to taste.
 */
export function readLine<T extends Line>(line: T): T {
  const canonical = cleanFoodName(line.canonical) ?? line.canonical;
  const unit = (line.unit ?? '').trim().toLowerCase();
  if (/^(?:fresh\s+)?garlic(?:\s+cloves?)?$/i.test(canonical) && line.unit !== undefined && (unit === '' || unit === 'each' || unit === 'whole' || /^(?:large|medium|small)?\s*cloves?$/.test(unit))) {
    return { ...line, canonical: canonical.replace(/\s+cloves?$/i, ''), unit: 'clove' };
  }
  if (/^servings?$/.test(unit) && isSeasoning(canonical)) return { ...line, canonical, amount: 1, unit: 'to taste' };
  return { ...line, canonical };
}

/** Lines with their names cleaned; a line whose name is only prep words is dropped, not saved as a food. */
export function cleanLines<T extends Line>(lines: T[]): T[] {
  return lines.flatMap((l) => (cleanFoodName(l.canonical) === null ? [] : [readLine({ ...l, canonical: l.canonical })])).map((l) => ({ ...l, canonical: l.canonical.slice(0, 80) }));
}
