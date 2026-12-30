import { withWaiting } from './step-times';
import { httpUrl } from './url';

export interface ExtractedRecipe {
  name: string;
  servings: number | null;
  ingredients: string[];
  steps: string[];
  image: string | null;
  rating: number | null;
  ratingCount: number | null;
  totalMinutes: number | null;
}

type Json = unknown;
const isObj = (v: Json): v is Record<string, Json> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s: string): string =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&([a-z]+);/gi, (m, n: string) => ENTITIES[n.toLowerCase()] ?? m)
    .replace(/\s+/g, ' ')
    .trim();

const text = (v: Json): string | null => (typeof v === 'string' && v.trim() ? decode(v) : null);

function typeIncludes(node: Record<string, Json>, type: string): boolean {
  const t = node['@type'];
  return t === type || (Array.isArray(t) && t.includes(type));
}

/** Every object in a JSON-LD document, descending through arrays, @graph and a page's mainEntity (at most 6 deep). */
function* walk(v: Json, depth = 0): Generator<Record<string, Json>> {
  if (depth > 6) return;
  if (Array.isArray(v)) {
    for (const x of v) yield* walk(x, depth + 1);
  } else if (isObj(v)) {
    yield v;
    if ('@graph' in v) yield* walk(v['@graph'], depth + 1);
    if ('mainEntity' in v) yield* walk(v.mainEntity, depth + 1);
  }
}

function firstNumber(v: Json): number | null {
  const items = Array.isArray(v) ? v : [v];
  for (const item of items) {
    if (typeof item === 'number' && item > 0) return item;
    if (typeof item === 'string') {
      const m = item.match(/\d+(?:\.\d+)?/);
      if (m && parseFloat(m[0]) > 0) return parseFloat(m[0]);
    }
  }
  return null;
}

/** One of these feeds several: "2 pizzas" is not 2 servings. */
const WHOLE_DISH = /^\s*(?:about\s+|makes\s+)?(?:\d+(?:\.\d+)?|one|an?|two)?\s*(?:\(?\d+[\s-]*(?:x\s*\d+[\s-]*)?inch\)?\s*)?(?:(?:large|small|medium|thin[- ]crust|deep[- ]dish|9x13|13x9)\s+)*(?:pizzas?|loaf|loaves|pies?|cakes?|pans?|casseroles?|batch(?:es)?|quiches?|tarts?|lasagnas?|quarts?|cups?|gallons?|pounds?)\b(?!\s+(?:burgers?|rolls?|pockets?|bites?|muffins?|slices?|servings?|bars?))/i;

/**
 * How many people a page's yield feeds. "2 pizzas (3 servings each)" is 6 and "1 loaf (16 slices)" is 16; "2 pizzas"
 * alone does not say, so it is null and the usual four is used. Read as 2 servings, a family of five would be sold
 * the flour for four pizzas.
 */
function servingsOf(v: Json): number | null {
  const items = (Array.isArray(v) ? v : [v]).filter((x): x is string | number => typeof x === 'string' || typeof x === 'number');
  for (const item of items) {
    if (typeof item !== 'string') continue;
    const each = /(\d+(?:\.\d+)?)[^\d(]*\((?:about\s+)?(\d+)(?:\s*(?:-|–|to)\s*\d+)?\s+(?:servings?|slices?|pieces?)\s+(?:each|per\b)/i.exec(item);
    if (each) return Number(each[1]) * Number(each[2]);
    const said = /(\d+)(?:\s*(?:-|–|to)\s*\d+)?\s*(?:servings?|people|persons?)\b/i.exec(item) ?? /\b(?:serves|servings?:?)\s*(\d+)/i.exec(item);
    if (said && Number(said[1]) > 0) return Number(said[1]);
  }
  const whole = items.find((x) => typeof x === 'string' && WHOLE_DISH.test(x));
  if (whole !== undefined) {
    const inside = /\(\s*(?:about\s+)?(\d+)\s+(?:slices?|pieces?|squares?|wedges?)/i.exec(String(whole));
    return inside ? Number(inside[1]) : null;
  }
  return firstNumber(v);
}

/** The widest image that states a numeric width, else the first image. */
/** A width as a number, or from a string such as "1600" or "1600 px", or a QuantitativeValue; 0 when it states none. */
function pixelWidth(v: Json | undefined): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (typeof v === 'string') {
    const n = Number.parseFloat(v.trim());
    return Number.isFinite(n) ? n : 0;
  }
  if (isObj(v)) return pixelWidth(v.value);
  return 0;
}

function bestImage(v: Json, base?: string): string | null {
  if (Array.isArray(v)) {
    let best: { url: string; width: number } | null = null;
    for (const x of v) {
      if (!isObj(x)) continue;
      const width = pixelWidth(x.width);
      if (!(width > 0)) continue;
      const url = firstImage(x, base);
      if (url && (!best || width > best.width)) best = { url, width };
    }
    if (best) return best.url;
  }
  return firstImage(v, base);
}

function firstImage(v: Json, base?: string): string | null {
  if (typeof v === 'string') return httpUrl(v, base);
  if (Array.isArray(v)) {
    for (const x of v) {
      const u = firstImage(x, base);
      if (u) return u;
    }
    return null;
  }
  if (isObj(v)) return firstImage(v.url ?? v.contentUrl, base);
  return null;
}

function steps(v: Json): string[] {
  if (typeof v === 'string') return v.split(/\n+/).map(decode).filter(Boolean);
  if (Array.isArray(v)) return v.flatMap(steps);
  if (isObj(v)) {
    if ('itemListElement' in v) return steps(v.itemListElement);
    const t = text(v.text) ?? text(v.name);
    return t ? [t] : [];
  }
  return [];
}

function minutes(v: Json): number | null {
  if (typeof v !== 'string') return null;
  const m = v.trim().match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i);
  if (!m) return null;
  const total = Number(m[1] ?? 0) * 1440 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) + Math.round(Number(m[4] ?? 0) / 60);
  return total > 0 ? total : null;
}

function num(v: Json): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? parseFloat(v.replace(/,/g, '')) : NaN;
  return Number.isFinite(n) ? n : null;
}

/**
 * A rating on a 0–5 scale. A page that rates out of 10 or 100 says so in bestRating, and its value is scaled
 * (audit B15). With no bestRating the value is kept as it is; cleanRating later drops anything above 5.
 */
function fiveStar(rating: Record<string, Json>): number | null {
  const value = num(rating.ratingValue);
  if (value === null) return null;
  const best = num(rating.bestRating);
  return best !== null && best > 5 ? (value * 5) / best : value;
}

const LD_TYPE = /type\s*=\s*["']application\/ld\+json["']/i;
const MAX_TAG = 2000;

/** The text of each JSON-LD script block. Scans with indexOf, so hostile input stays linear. */
function* ldBlocks(html: string): Generator<string> {
  const lower = html.toLowerCase();
  const hay = lower.length === html.length ? lower : html;
  let i = 0;
  for (;;) {
    const open = hay.indexOf('<script', i);
    if (open === -1) return;
    const tagEnd = hay.indexOf('>', open);
    if (tagEnd === -1) return;
    i = tagEnd + 1;
    if (tagEnd - open > MAX_TAG || !LD_TYPE.test(html.slice(open, tagEnd))) continue;
    const close = hay.indexOf('</script', i);
    if (close === -1) return;
    yield html.slice(i, close);
    i = close + 1;
  }
}

/**
 * Reads the first schema.org Recipe from a page's JSON-LD. Callers keep the steps only on the household's own
 * saved meal (through cleanSteps); they are never logged, cached in a shared table or put in a prompt.
 * Relative image URLs are resolved against `pageUrl`; only http(s) images are kept.
 */
export function extractRecipeJsonLd(html: string, pageUrl?: string): ExtractedRecipe | null {
  for (const block of ldBlocks(html)) {
    let doc: Json;
    try {
      doc = JSON.parse(block.trim());
    } catch {
      continue;
    }
    for (const node of walk(doc)) {
      if (!typeIncludes(node, 'Recipe')) continue;
      const rating = isObj(node.aggregateRating) ? node.aggregateRating : null;
      const ingredients = (Array.isArray(node.recipeIngredient) ? node.recipeIngredient : [])
        .map(text)
        .filter((s): s is string => s !== null);
      const how = steps(node.recipeInstructions);
      return {
        name: text(node.name) ?? '',
        servings: servingsOf(node.recipeYield),
        ingredients,
        steps: how,
        image: bestImage(node.image, pageUrl),
        rating: rating ? fiveStar(rating) : null,
        ratingCount: rating ? num(rating.ratingCount ?? rating.reviewCount) : null,
        totalMinutes: withWaiting(minutes(node.totalTime), how),
      };
    }
  }
  return null;
}

/** Why a page gave no recipe card, for the search drop logs (Dec 17). Never logs anything from the page itself. */
export type NoCardReason = 'challenge page' | 'list page' | 'microdata only' | 'other data' | 'no data';

const CHALLENGE_TITLE = /<title[^>]*>\s*(just a moment|attention required|access denied|are you a robot|verify you are human|please verify|security check|captcha)/i;
const LIST_TYPES = new Set(['ItemList', 'CollectionPage', 'SearchResultsPage']);

export function whyNoRecipeCard(html: string): NoCardReason {
  if (CHALLENGE_TITLE.test(html.slice(0, 20_000)) || /challenge-platform|cf-chl-|captcha-delivery/i.test(html.slice(0, 50_000))) {
    return 'challenge page';
  }
  let anyLd = false;
  for (const block of ldBlocks(html)) {
    anyLd = true;
    let json: Json;
    try {
      json = JSON.parse(block) as Json;
    } catch {
      continue;
    }
    for (const node of walk(json)) {
      const t = node['@type'];
      const types = Array.isArray(t) ? t : [t];
      if (types.some((x) => typeof x === 'string' && LIST_TYPES.has(x))) return 'list page';
    }
  }
  if (/itemtype\s*=\s*["']https?:\/\/schema\.org\/Recipe["']/i.test(html)) return 'microdata only';
  return anyLd ? 'other data' : 'no data';
}
