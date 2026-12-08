import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

vi.mock('server-only', () => ({}));

import { MAX_SENDS, runReminders, STOP_CLAIMING_MS, type RunDeps } from '@/lib/reminders/run';

// 2026-11-26 19:30 in Los Angeles (UTC-8) is 2026-11-27 03:30Z. Dinner is tomorrow (the 27th).
const NOW = new Date('2026-11-27T03:30:00Z');
const ORIGIN = 'https://basket.test';

const person = (id: string, phones: number, dinner = 'Slow-cooker three-bean chili', date = '2026-11-27') => ({
  user_id: id,
  time_zone: 'America/Los_Angeles',
  dinner_time: '18:00',
  prefs: { evening_on: true, evening_time: '19:30', timed_on: true, quiet_start: '22:00', quiet_end: '07:00' },
  subs: Array.from({ length: phones }, (_, i) => ({ endpoint: `https://fcm.googleapis.com/${id}-${i}`, p256dh: 'p', auth: 'a' })),
  dinners: [
    {
      week_meal_id: `wm-${id}`,
      meal_id: `m-${id}`,
      date,
      name: dinner,
      prep: [{ id: 'a', kind: 'soak', text: 'Soak the beans', on: true, when: 'night_before', hours: null }],
      prep_done: [],
    },
  ],
});
const idle = (id: string) => ({ ...person(id, 1), dinners: [] });

let logs: ReturnType<typeof vi.spyOn>[];
beforeEach(() => {
  logs = (['log', 'error', 'warn', 'info'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
});
afterEach(() => {
  for (const s of logs) for (const c of s.mock.calls) expect(JSON.stringify(c)).not.toMatch(/chili|fcm\.googleapis/);
  vi.restoreAllMocks();
});

type Mocked = { [K in 'material' | 'claim' | 'report' | 'send']: Mock<RunDeps[K]> } & Pick<RunDeps, 'now' | 'origin' | 'elapsedMs'>;
function deps(material: unknown, over: Partial<RunDeps> = {}): Mocked {
  return {
    material: vi.fn(async () => material),
    claim: vi.fn(async (_u: string, keys: string[]) => keys),
    report: vi.fn(async () => {}),
    send: vi.fn(async () => 'ok' as const),
    now: NOW,
    origin: ORIGIN,
    elapsedMs: () => 0,
    ...over,
  } as Mocked;
}

describe('runReminders', () => {
  it('claims then sends the evening summary to every phone, and reports', async () => {
    const d = deps([person('P1', 2), idle('P2')]);
    const r = await runReminders(d);
    expect(d.claim).toHaveBeenCalledTimes(1);
    expect(d.claim).toHaveBeenCalledWith('P1', ['evening:2026-11-27:wm-P1:m-P1']);
    expect(d.send).toHaveBeenCalledTimes(2);
    const [sub, payload, opts] = d.send.mock.calls[0];
    expect(sub.endpoint).toBe('https://fcm.googleapis.com/P1-0');
    const j = JSON.parse(payload);
    expect(j.web_push).toBe(8030);
    expect(j.notification.title).toBe('Tomorrow: Slow-cooker three-bean chili');
    expect(j.notification.navigate).toBe(`${ORIGIN}/week`);
    expect(opts).toEqual({ ttlSeconds: 5400, urgency: 'normal' });
    expect(d.report).toHaveBeenCalledWith(['https://fcm.googleapis.com/P1-0', 'https://fcm.googleapis.com/P1-1'], []);
    expect(r).toEqual({ sent: 2, gone: 0, failed: 0, claimFailed: 0 });
  });

  it('stops claiming once the route has run long (S5)', async () => {
    let n = 0;
    const d = deps([person('P1', 1), person('P2', 1)], { elapsedMs: () => (n++ === 0 ? 0 : STOP_CLAIMING_MS) });
    await runReminders(d);
    expect(d.claim).toHaveBeenCalledTimes(1);
    expect(d.claim).toHaveBeenCalledWith('P1', expect.any(Array));
  });

  it('sends nothing when another run claimed it first', async () => {
    const d = deps([person('P1', 1)], { claim: vi.fn(async () => []) });
    expect(await runReminders(d)).toEqual({ sent: 0, gone: 0, failed: 0, claimFailed: 0 });
    expect(d.send).not.toHaveBeenCalled();
    expect(d.report).not.toHaveBeenCalled();
  });

  it('reports a gone phone, and counts a failed one without listing it', async () => {
    const d = deps([person('P1', 2)], {
      send: vi.fn(async (s: { endpoint: string }) => (s.endpoint.endsWith('-0') ? ('gone' as const) : ('failed' as const))),
    });
    expect(await runReminders(d)).toEqual({ sent: 0, gone: 1, failed: 1, claimFailed: 0 });
    expect(d.report).toHaveBeenCalledWith([], ['https://fcm.googleapis.com/P1-0']);
  });

  it('a failed phone is in neither list', async () => {
    const d = deps([person('P1', 2)], {
      send: vi.fn(async (s: { endpoint: string }) => (s.endpoint.endsWith('-0') ? ('ok' as const) : ('failed' as const))),
    });
    expect(await runReminders(d)).toEqual({ sent: 1, gone: 0, failed: 1, claimFailed: 0 });
    expect(d.report).toHaveBeenCalledWith(['https://fcm.googleapis.com/P1-0'], []);
  });

  it('skips a person whose claim throws and still serves the next', async () => {
    const d = deps([person('P1', 1), person('P3', 1)], {
      claim: vi.fn(async (u: string, keys: string[]) => {
        if (u === 'P1') throw new Error('boom');
        return keys;
      }),
    });
    expect(await runReminders(d)).toEqual({ sent: 1, gone: 0, failed: 0, claimFailed: 1 });
    expect(d.send).toHaveBeenCalledTimes(1);
  });

  it('a failed claim sends nothing, is counted apart from failed sends, and logs only the rpc name and code', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const d = deps([person('P1', 1)], {
      claim: vi.fn(async () => {
        throw new Error('reminders_claim 42501');
      }),
    });
    const r = await runReminders(d);
    expect(r).toMatchObject({ sent: 0, gone: 0, failed: 0, claimFailed: 1 });
    expect(d.send).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    const line = warn.mock.calls[0].join(' ');
    expect(line).toContain('reminders_claim 42501');
    expect(line).not.toMatch(/https?:|P1/);
    warn.mockRestore();
  });

  it('a send that throws counts as failed; push_not_configured still reports then rethrows', async () => {
    const d = deps([person('P1', 2)], { send: vi.fn(async () => { throw new Error('x'); }) });
    expect(await runReminders(d)).toEqual({ sent: 0, gone: 0, failed: 2, claimFailed: 0 });
    const e = deps([person('P1', 2)], {
      send: vi.fn(async (s: { endpoint: string }) => {
        if (s.endpoint.endsWith('-1')) throw new Error('push_not_configured');
        return 'ok' as const;
      }),
    });
    await expect(runReminders(e)).rejects.toThrow('push_not_configured');
    expect(e.report).toHaveBeenCalledWith(['https://fcm.googleapis.com/P1-0'], []);
  });

  it('zeros for material that is not a list', async () => {
    const d = deps('nope');
    expect(await runReminders(d)).toEqual({ sent: 0, gone: 0, failed: 0, claimFailed: 0 });
    expect(d.claim).not.toHaveBeenCalled();
  });

  it('never sends or claims more than MAX_SENDS in a run', async () => {
    const d = deps(Array.from({ length: 400 }, (_, i) => person(`U${i}`, 1)));
    await runReminders(d);
    expect(d.send.mock.calls.length).toBeLessThanOrEqual(MAX_SENDS);
    expect(d.claim.mock.calls.length).toBeLessThanOrEqual(MAX_SENDS);
    expect(d.send.mock.calls.length).toBe(MAX_SENDS);
  });

  it('sends at most AT_ONCE at a time', async () => {
    let live = 0;
    let peak = 0;
    const d = deps([person('P1', 25)], {
      send: vi.fn(async () => {
        live++;
        peak = Math.max(peak, live);
        await new Promise((r) => setTimeout(r, 1));
        live--;
        return 'ok' as const;
      }),
    });
    await runReminders(d);
    expect(peak).toBe(10);
  });
});
