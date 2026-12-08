import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db/types';
import type { SendResult } from '@/lib/push/send';
import { dueFor, parseMaterial, type PushSub } from '@/lib/reminders/due';
import { pushPayload } from '@/lib/reminders/message';

/*
 * What the scheduler's door does with the database's material: for each person, work out what is due, claim each
 * message's key first (the claim is what makes a send happen at most once), send only what came back claimed, and
 * report which phones took it and which are gone. Every outside thing is injected so tests need no network. The only
 * log line is a failed claim's rpc name and error code: a dinner name, an endpoint or the token never reaches a log.
 */

export interface RunDeps {
  material: () => Promise<unknown>;
  claim: (userId: string, keys: string[]) => Promise<string[]>;
  report: (ok: string[], gone: string[]) => Promise<void>;
  send: (sub: PushSub, payload: string, opts: { ttlSeconds: number; urgency: 'normal' | 'high' }) => Promise<SendResult>;
  now: Date;
  origin: string;
  /** Time since the route started (injected for tests). */
  elapsedMs: () => number;
}

export const MAX_SENDS = 300;
export const AT_ONCE = 10;
export const STOP_CLAIMING_MS = 40_000;

export async function runReminders(d: RunDeps): Promise<{ sent: number; gone: number; failed: number; claimFailed: number }> {
  const people = parseMaterial(await d.material());
  const ok = new Set<string>();
  const goneSet = new Set<string>();
  let sent = 0;
  let gone = 0;
  let failed = 0;
  let claimFailed = 0;
  let planned = 0;

  try {
    for (const person of people) {
      const due = dueFor(person, d.now);
      if (due.length === 0 || person.subs.length === 0) continue;
      // Left unclaimed, it is picked up 15 minutes later if still due.
      if (planned + due.length * person.subs.length > MAX_SENDS || d.elapsedMs() >= STOP_CLAIMING_MS) continue;

      let got: string[];
      try {
        got = await d.claim(person.userId, due.map((m) => m.key));
      } catch (e) {
        // Nothing was claimed, so nothing is sent for this person; counted apart from failed sends.
        claimFailed++;
        console.warn('reminders claim failed', e instanceof Error && /^reminders_\w+ \w+$/.test(e.message) ? e.message : 'unknown');
        continue;
      }
      const claimed = due.filter((m) => got.includes(m.key));
      planned += claimed.length * person.subs.length;

      const jobs = claimed.flatMap((m) => {
        const payload = pushPayload(m, d.origin);
        return person.subs.map((sub) => ({ sub, payload, opts: { ttlSeconds: m.ttlSeconds, urgency: m.urgency } }));
      });
      for (let i = 0; i < jobs.length; i += AT_ONCE) {
        const results = await Promise.all(
          jobs.slice(i, i + AT_ONCE).map(async (j): Promise<SendResult | 'unconfigured'> => {
            try {
              return await d.send(j.sub, j.payload, j.opts);
            } catch (e) {
              return e instanceof Error && e.message === 'push_not_configured' ? 'unconfigured' : 'failed';
            }
          }),
        );
        results.forEach((r, k) => {
          if (r === 'unconfigured') return;
          const endpoint = jobs[i + k].sub.endpoint;
          if (r === 'ok') {
            sent++;
            ok.add(endpoint);
          } else if (r === 'gone') {
            gone++;
            goneSet.add(endpoint);
          } else failed++;
        });
        // The rest of this batch is counted and reported first; then the run stops.
        if (results.includes('unconfigured')) throw new Error('push_not_configured');
      }
    }
  } finally {
    if (ok.size > 0 || goneSet.size > 0) await d.report([...ok], [...goneSet]);
  }
  return { sent, gone, failed, claimFailed };
}

/** The three rpc calls, all carrying the cron token; an rpc error throws (without its message). */
export function dbDeps(sb: SupabaseClient<Database>, token: string): Pick<RunDeps, 'material' | 'claim' | 'report'> {
  return {
    material: async () => {
      const r = await sb.rpc('reminders_material', { token });
      if (r.error) throw new Error(`reminders_material ${r.error.code}`);
      return r.data;
    },
    claim: async (userId, keys) => {
      const r = await sb.rpc('reminders_claim', { token, p_user: userId, p_keys: keys });
      if (r.error) throw new Error(`reminders_claim ${r.error.code}`);
      return r.data ?? [];
    },
    report: async (ok, gone) => {
      const r = await sb.rpc('reminders_report', { token, p_ok: ok, p_gone: gone });
      if (r.error) throw new Error(`reminders_report ${r.error.code}`);
    },
  };
}
