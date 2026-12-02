import 'server-only';
import { instacartApiKey, instacartEnv, instacartHost, isInstacartConfigured, type InstacartEnv } from './config';
import { toLineItems, type SendItem } from './line-items';

/**
 * One tap → a fresh Instacart shopping-list link (never stored). The family picks Safeway and pays in Instacart.
 * Logs carry the status only: never the key, the header, the body or the link.
 */

export type InstacartFailure = 'not_authorized' | 'refused' | 'busy' | 'unavailable';

export class InstacartError extends Error {
  constructor(readonly reason: InstacartFailure) {
    super(`instacart ${reason}`);
    this.name = 'InstacartError';
  }
}

const PATH = '/idp/v1/products/products_link';
const TIMEOUT_MS = 10_000;
const FAKE_LINK = 'https://customers.dev.instacart.tools/store/shopping_lists/fake';

const isHostOf = (host: string, domain: string): boolean => host === domain || host.endsWith(`.${domain}`);

/** https on instacart.com (or a subdomain); instacart.tools only in development or fake. */
export function isInstacartLink(url: string, env: InstacartEnv): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:' || u.username || u.password) return false;
  const host = u.hostname.toLowerCase();
  if (isHostOf(host, 'instacart.com')) return true;
  return env !== 'production' && isHostOf(host, 'instacart.tools');
}

function failureFor(status: number): InstacartFailure {
  if (status === 401 || status === 403) return 'not_authorized';
  if (status === 400) return 'refused';
  if (status === 429) return 'busy';
  return 'unavailable';
}

export async function createShoppingListLink(
  items: SendItem[],
  opts: { title: string; linkbackUrl: string },
): Promise<string> {
  if (!isInstacartConfigured()) throw new InstacartError('unavailable');
  const lineItems = toLineItems(items);
  const env = instacartEnv();
  if (env === 'fake') return `${FAKE_LINK}?items=${lineItems.length}`;

  let res: Response;
  try {
    res = await fetch(`${instacartHost()}${PATH}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${instacartApiKey()}`, Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: opts.title,
        link_type: 'shopping_list',
        expires_in: 7,
        line_items: lineItems,
        landing_page_configuration: { partner_linkback_url: opts.linkbackUrl },
      }),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    // Timeout or network failure: nothing about the request is worth logging.
    throw new InstacartError('unavailable');
  }

  if (!res.ok) {
    console.error('instacart link failed', res.status);
    throw new InstacartError(failureFor(res.status));
  }

  let url: unknown;
  try {
    url = ((await res.json()) as { products_link_url?: unknown } | null)?.products_link_url;
  } catch {
    throw new InstacartError('unavailable');
  }
  if (typeof url !== 'string' || !isInstacartLink(url, env)) throw new InstacartError('unavailable');
  return url;
}
