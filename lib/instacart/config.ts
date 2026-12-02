import 'server-only';
import { fakeOn } from '@/lib/fake';

/**
 * The one place INSTACART_* is read. The key never leaves the server and is never logged.
 * Without a usable setup everything reports "not configured" and nothing throws.
 */

export type InstacartEnv = 'development' | 'production' | 'fake';

const HOSTS = {
  development: 'https://connect.dev.instacart.tools',
  production: 'https://connect.instacart.com',
} as const;

/** INSTACART_FAKE=1, off Vercel only (local and CI). */
const isFake = (): boolean => fakeOn('INSTACART_FAKE');

/** INSTACART_ENV when it is one of the two known values, else null. */
function namedEnv(): 'development' | 'production' | null {
  const v = process.env.INSTACART_ENV;
  return v === 'development' || v === 'production' ? v : null;
}

/** Fake, or a key with a known INSTACART_ENV. A production deploy pointed at the dev host does not count. */
export function isInstacartConfigured(): boolean {
  if (isFake()) return true;
  const env = namedEnv();
  if (!process.env.INSTACART_API_KEY || env === null) return false;
  return !(process.env.VERCEL_ENV === 'production' && env === 'development');
}

/** Which Instacart this server talks to. Unset or unknown reads as production, the strictest link check. */
export function instacartEnv(): InstacartEnv {
  if (isFake()) return 'fake';
  return namedEnv() ?? 'production';
}

export function instacartHost(): string {
  return instacartEnv() === 'production' ? HOSTS.production : HOSTS.development;
}

/** The secret, for the Authorization header only. */
export const instacartApiKey = (): string => process.env.INSTACART_API_KEY ?? '';
