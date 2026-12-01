/** An absolute http(s) URL (resolved against `base` when given), or null. Rejects javascript:, data: and the like. */
export function httpUrl(value: unknown, base?: string): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const u = new URL(value.trim(), base);
    return (u.protocol === 'http:' || u.protocol === 'https:') && u.href.length <= 2000 ? u.href : null;
  } catch {
    return null;
  }
}

/**
 * A page on spoonacular.com or one of its subdomains (never a site whose name merely ends in "spoonacular.com").
 * Spoonacular's terms let a meal keep only its id, title and image, so such a page's steps, minutes and rating are
 * never read into a meal: by the facts backfill or by a pasted link. A link that does not parse is not one.
 */
export function isSpoonacularUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/\.$/, '');
    return host === 'spoonacular.com' || host.endsWith('.spoonacular.com');
  } catch {
    return false;
  }
}
