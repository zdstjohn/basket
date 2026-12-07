import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_PREFS, deleteSubscription, getPrefs, mySubscriptions, saveSubscription, savePrefs } from '@/lib/db/queries/reminders';

const row = {
  user_id: 'u1',
  evening_on: false,
  evening_time: '20:15:00',
  timed_on: true,
  quiet_start: '21:30:00',
  quiet_end: '07:00:00',
  updated_at: 'x',
};

/** A thenable query builder: every method returns it, and awaiting it (or .single/.maybeSingle) gives `result`. */
function sbWith(result: { data?: unknown; error?: { message: string; code?: string } | null }) {
  const calls: Record<string, unknown[][]> = {};
  const q: Record<string, unknown> = {};
  for (const m of ['select', 'upsert', 'insert', 'delete', 'eq', 'order']) {
    q[m] = (...a: unknown[]) => {
      (calls[m] ??= []).push(a);
      return q;
    };
  }
  q.maybeSingle = async () => ({ data: result.data ?? null, error: result.error ?? null });
  q.single = async () => ({ data: result.data ?? null, error: result.error ?? null });
  q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: result.data ?? null, error: result.error ?? null }).then(ok);
  const from = vi.fn(() => q);
  return { sb: { from } as never, from, calls };
}

describe('getPrefs', () => {
  it('is the defaults when there is no row', async () => {
    const { sb } = sbWith({ data: null });
    expect(await getPrefs(sb)).toEqual(DEFAULT_PREFS);
    expect(DEFAULT_PREFS).toEqual({ eveningOn: true, eveningTime: '19:30', timedOn: true, quietStart: '21:00', quietEnd: '07:00' });
  });
  it('cuts stored times to HH:MM', async () => {
    const { sb } = sbWith({ data: row });
    expect(await getPrefs(sb)).toEqual({ eveningOn: false, eveningTime: '20:15', timedOn: true, quietStart: '21:30', quietEnd: '07:00' });
  });
});

describe('savePrefs', () => {
  it('upserts only what changed, on user_id, and returns what is saved', async () => {
    const { sb, calls } = sbWith({ data: { ...row, evening_on: true } });
    const saved = await savePrefs(sb, { eveningTime: '20:15' });
    expect(calls.upsert[0][0]).toEqual({ evening_time: '20:15' });
    expect(calls.upsert[0][1]).toEqual({ onConflict: 'user_id' });
    expect(saved.eveningTime).toBe('20:15');
  });
  it('an empty patch still makes the row exist', async () => {
    const { sb, calls } = sbWith({ data: row });
    await savePrefs(sb, {});
    expect(Object.keys(calls.upsert[0][0] as object)).toEqual(['updated_at']);
  });
  it('throws on an error', async () => {
    const { sb } = sbWith({ error: { message: 'no' } });
    await expect(savePrefs(sb, {})).rejects.toThrow('no');
  });
});

describe('subscriptions', () => {
  const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', p256dh: 'p'.repeat(30), auth: 'a'.repeat(12), device: 'android' as const };
  it("maps code 23505 to 'taken'", async () => {
    const { sb } = sbWith({ error: { message: 'dup', code: '23505' } });
    expect(await saveSubscription(sb, sub)).toBe('taken');
  });
  it('throws on any other error', async () => {
    const { sb } = sbWith({ error: { message: 'too_many_devices', code: 'P0001' } });
    await expect(saveSubscription(sb, sub)).rejects.toThrow('too_many_devices');
  });
  it("is 'ok' on success, a plain insert", async () => {
    const { sb, calls } = sbWith({});
    expect(await saveSubscription(sb, sub)).toBe('ok');
    expect(calls.insert[0][0]).toEqual(sub);
  });
  it('lists mine and deletes by endpoint', async () => {
    const a = sbWith({ data: [{ endpoint: 'e' }] });
    expect(await mySubscriptions(a.sb)).toEqual([{ endpoint: 'e' }]);
    const b = sbWith({});
    await deleteSubscription(b.sb, 'e');
    expect(b.calls.eq[0]).toEqual(['endpoint', 'e']);
  });
});
