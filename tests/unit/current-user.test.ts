import { describe, expect, it, vi } from 'vitest';
import { currentUserId } from '@/lib/db/auth';

const sbWith = (getClaims: () => Promise<unknown>) => ({ auth: { getClaims, getUser: vi.fn() } }) as never;

describe('currentUserId (sign-in read from the session, no login-server call; Dec 18 speed pass)', () => {
  it("is the signed-in user's id from the verified session", async () => {
    const sb = sbWith(async () => ({ data: { claims: { sub: 'u1' } }, error: null }));
    expect(await currentUserId(sb)).toBe('u1');
    expect((sb as { auth: { getUser: ReturnType<typeof vi.fn> } }).auth.getUser).not.toHaveBeenCalled();
  });
  it('is null with no session, a bad session or an error', async () => {
    expect(await currentUserId(sbWith(async () => ({ data: null, error: null })))).toBeNull();
    expect(await currentUserId(sbWith(async () => ({ data: null, error: new Error('invalid JWT') })))).toBeNull();
    expect(await currentUserId(sbWith(async () => ({ data: { claims: {} }, error: null })))).toBeNull();
    expect(await currentUserId(sbWith(async () => ({ data: { claims: { sub: '' } }, error: null })))).toBeNull();
  });
  it('is null when reading the session throws', async () => {
    expect(await currentUserId(sbWith(async () => Promise.reject(new Error('down'))))).toBeNull();
  });
});
