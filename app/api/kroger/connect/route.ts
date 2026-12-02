import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { safeNext } from '@/lib/auth/safe-next';
import { createServerClient } from '@/lib/db/server';
import { getMyHousehold } from '@/lib/db/queries/household';
import { fakeOn } from '@/lib/fake';
import { krogerStore } from '@/lib/kroger/banner';
import { cartChains } from '@/lib/kroger/cart-chains';
import { linkStatus } from '@/lib/kroger/link';
import { authorizeUrl, isCartConfigured, newPkce } from '@/lib/kroger/oauth';
import { OAUTH_COOKIE, OAUTH_COOKIE_PATH, backTo } from '@/lib/kroger/redirect';
import { seal } from '@/lib/kroger/vault';

/**
 * True for a household whose store Basket cannot send a cart to and whose person has no Kroger link: signing in
 * could never lead to a send, so they are not asked to. A person who is already linked may sign in again, to
 * fix the link. If either read fails, the sign-in goes on as before: it sends nothing.
 */
async function storeCannotSendAndNotConnected(sb: Awaited<ReturnType<typeof createServerClient>>, userId: string): Promise<boolean> {
  try {
    const household = await getMyHousehold(sb);
    if (!household || krogerStore(household.kroger_location_name, cartChains()).canSendCart) return false;
    return !(await linkStatus(sb, userId)).connected;
  } catch {
    return false;
  }
}

/** Starts the Fred Meyer sign-in: keeps state and the PKCE verifier in a sealed cookie, then sends the shopper to Kroger. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const next = safeNext(url.searchParams.get('next'));
  const sb = await createServerClient();
  const { data } = await sb.auth.getUser();
  if (!data.user) return NextResponse.redirect(new URL('/login', url.origin), 302);
  if (await storeCannotSendAndNotConnected(sb, data.user.id)) return NextResponse.redirect(new URL('/household', url.origin), 303);
  if (!isCartConfigured()) return NextResponse.redirect(backTo(url.origin, next, 'failed'), 302);

  try {
    const state = randomBytes(32).toString('base64url');
    const { verifier, challenge } = newPkce();
    const sealed = seal(JSON.stringify({ state, verifier, next, uid: data.user.id, iat: Date.now() }), 'oauth');
    const target = fakeOn('KROGER_FAKE')
      ? new URL(`${OAUTH_COOKIE_PATH}?code=fake-code&state=${state}`, url.origin)
      : authorizeUrl(state, challenge);
    const res = NextResponse.redirect(target, 302);
    res.cookies.set(OAUTH_COOKIE, sealed, {
      httpOnly: true,
      sameSite: 'lax',
      secure: url.protocol === 'https:',
      path: OAUTH_COOKIE_PATH,
      maxAge: 600,
    });
    return res;
  } catch {
    return NextResponse.redirect(backTo(url.origin, next, 'failed'), 302);
  }
}
