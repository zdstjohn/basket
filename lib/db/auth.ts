import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * The signed-in user's id, read from the session itself (Dec 18 speed pass). The project signs sessions with an
 * ES256 key, so getClaims checks the signature and expiry here, with no call to the login server (that call cost
 * about 140 ms on every page and request). Trade-off, accepted by the owner: a session signed out on another phone
 * stays valid here until it expires (at most an hour). Null with no session, a bad one, or any error.
 */
export async function currentUserId(sb: Pick<SupabaseClient, 'auth'>): Promise<string | null> {
  try {
    const { data, error } = await sb.auth.getClaims();
    if (error || !data) return null;
    const sub = (data.claims as { sub?: unknown } | undefined)?.sub;
    return typeof sub === 'string' && sub ? sub : null;
  } catch {
    return null;
  }
}
