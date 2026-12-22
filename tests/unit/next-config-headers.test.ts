import { describe, expect, it } from 'vitest';
import nextConfig from '@/next.config';

describe('security headers', () => {
  it('sends the four plain headers on every path, and no script CSP', async () => {
    const rules = await nextConfig.headers?.();
    expect(rules).toHaveLength(2);
    expect(rules?.[0].source).toBe('/:path*');
    const h = Object.fromEntries((rules?.[0].headers ?? []).map(({ key, value }) => [key, value]));
    expect(h).toEqual({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'X-Frame-Options': 'DENY',
      // microphone=(self): with microphone=() Chrome and Safari refuse speech recognition, so Talk to Basket's mic
      // could never work on the live site (audit, Dec 21).
      'Permissions-Policy': 'camera=(), microphone=(self), geolocation=()',
    });
    expect(nextConfig.poweredByHeader).toBe(false);
    expect(rules?.[1].source).toBe('/sw.js');
    expect(rules?.[1].headers).toEqual([{ key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' }]);
  });
});
