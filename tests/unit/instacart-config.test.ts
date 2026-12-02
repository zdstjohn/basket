import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { instacartEnv, instacartHost, isInstacartConfigured } from '@/lib/instacart/config';

beforeEach(() => {
  vi.stubEnv('INSTACART_API_KEY', '');
  vi.stubEnv('INSTACART_ENV', '');
  vi.stubEnv('INSTACART_FAKE', '');
  vi.stubEnv('VERCEL', '');
  vi.stubEnv('VERCEL_ENV', '');
});
afterEach(() => vi.unstubAllEnvs());

describe('instacart config', () => {
  it('fake on, off Vercel: configured, env fake, dev host', () => {
    vi.stubEnv('INSTACART_FAKE', '1');
    expect(isInstacartConfigured()).toBe(true);
    expect(instacartEnv()).toBe('fake');
    expect(instacartHost()).toBe('https://connect.dev.instacart.tools');
  });

  it('fake is ignored on Vercel: no key means not configured', () => {
    vi.stubEnv('VERCEL', '1');
    vi.stubEnv('INSTACART_FAKE', '1');
    expect(isInstacartConfigured()).toBe(false);
    expect(instacartEnv()).not.toBe('fake');
  });

  it('key + development: dev host', () => {
    vi.stubEnv('INSTACART_API_KEY', 'k');
    vi.stubEnv('INSTACART_ENV', 'development');
    expect(isInstacartConfigured()).toBe(true);
    expect(instacartEnv()).toBe('development');
    expect(instacartHost()).toBe('https://connect.dev.instacart.tools');
  });

  it('key + production: prod host', () => {
    vi.stubEnv('INSTACART_API_KEY', 'k');
    vi.stubEnv('INSTACART_ENV', 'production');
    expect(isInstacartConfigured()).toBe(true);
    expect(instacartEnv()).toBe('production');
    expect(instacartHost()).toBe('https://connect.instacart.com');
  });

  it('a production deploy pointed at the dev host is not configured', () => {
    vi.stubEnv('INSTACART_API_KEY', 'k');
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('INSTACART_ENV', 'development');
    expect(isInstacartConfigured()).toBe(false);
  });

  it('key without INSTACART_ENV, an unknown INSTACART_ENV, or no key: not configured', () => {
    vi.stubEnv('INSTACART_API_KEY', 'k');
    expect(isInstacartConfigured()).toBe(false);
    vi.stubEnv('INSTACART_ENV', 'staging');
    expect(isInstacartConfigured()).toBe(false);
    vi.stubEnv('INSTACART_API_KEY', '');
    vi.stubEnv('INSTACART_ENV', 'production');
    expect(isInstacartConfigured()).toBe(false);
  });

  it('never throws without any env', () => {
    expect(() => [isInstacartConfigured(), instacartEnv(), instacartHost()]).not.toThrow();
  });
});
