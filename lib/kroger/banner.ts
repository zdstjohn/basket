// Names a Kroger-family store from the name Kroger gave its location. No server-only: the browser uses it too.

export type KrogerChain = 'FRED' | 'QFC' | 'OTHER';

export interface KrogerStore {
  chain: KrogerChain;
  name: string;
  place: string | null;
  canSendCart: boolean;
  cartUrl: string | null;
}

const CHAIN_NAMES: Record<string, string> = {
  FRED: 'Fred Meyer',
  QFC: 'QFC',
  KROGER: 'Kroger',
  RALPHS: 'Ralphs',
  KINGSOOPERS: 'King Soopers',
  SMITHS: 'Smith’s',
  FRYS: 'Fry’s',
};

const CART_URLS: Record<'FRED' | 'QFC', string> = {
  FRED: 'https://www.fredmeyer.com/cart',
  QFC: 'https://www.qfc.com/cart',
};

/** The display name of a Kroger chain code, or null for a chain Basket does not know. */
export function chainDisplayName(chain: string): string | null {
  return Object.hasOwn(CHAIN_NAMES, chain) ? CHAIN_NAMES[chain] : null;
}

/** A known display name at the start, then the end or optional spaces, "-" and optional spaces. */
function knownPrefix(locationName: string, display: string): { place: string | null } | null {
  const m = new RegExp(`^${display}(?:\\s*-\\s*(.*)|\\s*)$`, 'i').exec(locationName.trim());
  if (!m) return null;
  return { place: m[1]?.trim() || null };
}

/** "Fred Meyer - Tacoma-Sprague" for a Kroger name, with the display name put in front when Kroger left it off. */
export function locationDisplayName(chain: string, locationName: string | undefined): string {
  const display = chainDisplayName(chain);
  const raw = locationName?.trim();
  if (!display) return raw || 'Store';
  if (!raw) return display;
  const known = knownPrefix(raw, display);
  if (known) return known.place ? `${display} - ${known.place}` : display;
  return `${display} - ${raw}`;
}

/** The store a Kroger location name stands for. Every caller passes the server's list of cart chains. */
export function krogerStore(locationName: string | null | undefined, cartChains: readonly KrogerChain[]): KrogerStore {
  const raw = locationName?.trim();
  if (!raw) return known('FRED', null, cartChains);
  for (const chain of ['FRED', 'QFC'] as const) {
    const hit = knownPrefix(raw, CHAIN_NAMES[chain]);
    if (hit) return known(chain, hit.place, cartChains);
  }
  const i = raw.indexOf(' - ');
  const name = i < 0 ? raw : raw.slice(0, i).trim();
  const place = i < 0 ? null : raw.slice(i + 3).trim() || null;
  return { chain: 'OTHER', name: name || raw, place, canSendCart: false, cartUrl: null };
}

/** The Household account row's detail for a connected account: a store Basket can't send to says so. */
export function connectedDetail(store: KrogerStore): string {
  return store.canSendCart ? 'Connected' : `Connected. Basket can’t send to a ${store.name} cart yet.`;
}

function known(chain: 'FRED' | 'QFC', place: string | null, cartChains: readonly KrogerChain[]): KrogerStore {
  const canSendCart = cartChains.includes(chain);
  return { chain, name: CHAIN_NAMES[chain], place, canSendCart, cartUrl: canSendCart ? CART_URLS[chain] : null };
}
