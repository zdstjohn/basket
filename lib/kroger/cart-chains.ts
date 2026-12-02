import 'server-only';

/** The chains whose cart Basket may send to (KROGER_CART_CHAINS, a comma list). Default: Fred Meyer only. */
export function cartChains(): ('FRED' | 'QFC')[] {
  const wanted = (process.env.KROGER_CART_CHAINS ?? '')
    .split(',')
    .map((s) => s.trim().toUpperCase());
  const out = (['FRED', 'QFC'] as const).filter((c) => wanted.includes(c));
  return out.length ? out : ['FRED'];
}
