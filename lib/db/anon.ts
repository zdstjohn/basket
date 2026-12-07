import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from './types';
import { requireSupabaseEnv } from './env';

/**
 * The publishable key with no cookies and no session (role anon). Only for the cron functions: the cron route is
 * its callers are the two cron routes, basket and reminders (tests/unit/sales-guard.test.ts), and what it may do is locked by a single-use token, not the role.
 */
export function createAnonClient(): SupabaseClient<Database> {
  const { url, key } = requireSupabaseEnv(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  );
  return createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
