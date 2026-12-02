import 'server-only';
import { forgetKrogerToken, getKrogerToken } from './token';

/** A non-200 Kroger answer. Carries the status only: never a token, a header or the URL. */
export class KrogerHttpError extends Error {
  readonly status: number;
  constructor(path: string, status: number) {
    super(`kroger ${path} ${status}`);
    this.name = 'KrogerHttpError';
    this.status = status;
  }
}

const TIMEOUT_MS = 5000;
const API = 'https://api.kroger.com/v1';

/** GET a Kroger API path with the app token. Throws a KrogerHttpError on any non-200 answer. */
export async function krogerGet<T>(path: string, params: Record<string, string>): Promise<T> {
  const url = `${API}${path}?${new URLSearchParams(params)}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${await getKrogerToken()}`, Accept: 'application/json' },
    cache: 'no-store',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (res.status === 401) forgetKrogerToken();
  if (!res.ok) throw new KrogerHttpError(path, res.status);
  return (await res.json()) as T;
}
