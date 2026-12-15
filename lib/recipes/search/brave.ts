import 'server-only';
import type { SearchHit, SearchMeter, WebSearchProvider } from './provider';

interface BraveResponse {
  web?: { results?: { url?: unknown; title?: unknown }[] };
}

async function run(query: string, count: number, key: string, meter?: SearchMeter, offset = 0): Promise<SearchHit[]> {
  const url = new URL('https://api.search.brave.com/res/v1/web/search');
  url.searchParams.set('q', query);
  url.searchParams.set('count', String(Math.min(count, 20)));
  if (offset > 0) url.searchParams.set('offset', String(Math.min(offset, 9)));
  if (meter) meter.braveCalls++; // counted when sent: a request that fails or times out is still billed
  const res = await fetch(url, {
    headers: { accept: 'application/json', 'x-subscription-token': key },
    signal: AbortSignal.timeout(4000),
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`Brave search failed: HTTP ${res.status}`);
  const body = (await res.json()) as BraveResponse;
  const hits: SearchHit[] = [];
  for (const r of body.web?.results ?? []) {
    if (typeof r.url === 'string' && typeof r.title === 'string') hits.push({ url: r.url, title: r.title });
  }
  return hits;
}

/**
 * One plain query. Recipe sites rank on their own for "<dish> recipe"; searchSites reads the trusted sites first and
 * the open web after them, so no site-limited query is needed (one call per search, not one or two).
 */
export const braveSearch: WebSearchProvider = {
  async search(query, count, meter, offset = 0) {
    const key = process.env.BRAVE_SEARCH_API_KEY;
    if (!key) throw new Error('BRAVE_SEARCH_API_KEY is not set');
    return run(query, count, key, meter, offset);
  },
};
