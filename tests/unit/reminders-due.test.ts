import { describe, expect, it } from 'vitest';
import { dueFor, inQuiet, localNow, openItems, parseMaterial, type UserMaterial } from '@/lib/reminders/due';
import { at, chiliOn, marinate, mat, rawOk, tofuDoneOn, tofuOn } from './reminders-fixtures';

const keys = (u: UserMaterial, t: Date) => dueFor(u, t).map((m) => m.key);

describe('dueFor', () => {
  it.each([['19:29', 0], ['19:30', 1], ['19:44', 1], ['20:59', 1], ['21:00', 0], ['07:00', 0]] as const)(
    'evening summary at %s → %s',
    (t, n) => expect(keys(mat(), at(t, '2026-11-25')).filter((k) => k.startsWith('evening:'))).toHaveLength(n),
  );

  it('says nothing when tomorrow needs nothing, is all done, or is switched off', () => {
    expect(keys(mat({ dinners: [] }), at('19:30', '2026-11-25'))).toEqual([]);
    expect(keys(mat({ done: ['soak', 'slow'] }), at('19:30', '2026-11-25')).filter((k) => k.startsWith('evening:'))).toEqual([]);
    expect(keys(mat({ prefs: { eveningOn: false } }), at('19:30', '2026-11-25')).filter((k) => k.startsWith('evening:'))).toEqual([]);
    expect(keys(mat({ itemsOff: ['soak', 'slow'] }), at('19:30', '2026-11-25')).filter((k) => k.startsWith('evening:'))).toEqual([]);
  });

  it.each([['13:29', 0], ['13:30', 1], ['13:59', 1], ['14:00', 0]] as const)(
    'timed marinate (by 2:00 pm) at %s → %s',
    (t, n) => expect(keys(mat(), at(t, '2026-11-25')).filter((k) => k.startsWith('timed:'))).toHaveLength(n),
  );

  it('drops a timed reminder whose moment is in quiet hours, even after quiet ends', () => {
    const early = mat({ dinners: [chiliOn('2026-11-26')], dinnerTime: '14:30' }); // slow 8 h → by 06:30, send 06:00
    expect(keys(early, at('06:15', '2026-11-26'))).toEqual([]);
    const edge = mat({ dinners: [chiliOn('2026-11-26')], dinnerTime: '15:15' }); // by 07:15, send 06:45 (quiet)
    expect(keys(edge, at('07:00', '2026-11-26'))).toEqual([]);
  });

  it('skips a done item and a switched-off kind', () => {
    expect(keys(mat({ dinners: [tofuDoneOn('2026-11-25')] }), at('13:30', '2026-11-25'))).toEqual([]);
    expect(keys(mat({ prefs: { timedOn: false } }), at('13:30', '2026-11-25'))).toEqual([]);
  });

  it('never outlives its moment (M5)', () => {
    const ev = dueFor(mat(), at('20:45', '2026-11-25'))[0];
    expect(ev.ttlSeconds).toBe(15 * 60); // quiet starts at 21:00, before E + 90 (21:00 too)
    expect(dueFor(mat({ prefs: { quietStart: '23:00' } }), at('19:30', '2026-11-25'))[0].ttlSeconds).toBe(90 * 60);
    const timed = dueFor(mat(), at('13:45', '2026-11-25')).find((m) => m.key.startsWith('timed:'))!;
    expect(timed.ttlSeconds).toBe(15 * 60); // by 14:00
    expect(timed.urgency).toBe('high');
    expect(ev.urgency).toBe('normal');
    expect(dueFor(mat(), at('13:59', '2026-11-25')).find((m) => m.key.startsWith('timed:'))!.ttlSeconds).toBe(60); // floor
  });

  it('counts the TTL from now, not from the top of the minute', () => {
    const t = new Date(at('20:45', '2026-11-25').getTime() + 30_000);
    expect(dueFor(mat(), t)[0].ttlSeconds).toBe(14 * 60 + 30);
  });

  it('counts the TTL in real seconds across the clock change', () => {
    // 2026-11-01: 01:00–02:00 happens twice in Los Angeles. Evening at 00:30 with quiet hours off;
    // E + 90 is 02:00 local, which is 2 h 30 min of real time after 00:30.
    const u = mat({
      dinners: [chiliOn('2026-11-02')],
      prefs: { eveningTime: '00:30', quietStart: '08:00', quietEnd: '08:00' },
    });
    const m = dueFor(u, new Date('2026-11-01T07:30:00Z')); // 00:30 PDT
    expect(m.map((x) => x.key)).toEqual(['evening:2026-11-02:wm-chili:meal-chili']);
    expect(m[0].ttlSeconds).toBe(150 * 60);
  });

  it('a timed reminder also ends when quiet hours start (review: 20:50, by 21:10, quiet at 21:00)', () => {
    // Marinate 1 h before a 22:10 dinner: by 21:10, sent from 20:40.
    const u = mat({ dinners: [tofuOn('2026-11-25', { prep: [{ ...marinate, hours: 1 }] })], dinnerTime: '22:10' });
    const m = dueFor(u, at('20:50', '2026-11-25'));
    expect(m.map((x) => x.key)).toEqual(['timed:2026-11-25:wm-tofu:meal-tofu:marinate']);
    expect(m[0].ttlSeconds).toBe(10 * 60); // to 21:00, not 21:10
    const off = mat({ dinners: u.dinners, dinnerTime: '22:10', prefs: { quietStart: '08:00', quietEnd: '08:00' } });
    expect(dueFor(off, at('20:50', '2026-11-25'))[0].ttlSeconds).toBe(20 * 60); // quiet hours off: to 21:10
  });

  it('sends nothing with under a minute left, so the 60 s floor never runs into quiet hours or past by', () => {
    const half = (hhmm: string) => new Date(at(hhmm, '2026-11-25').getTime() + 30_000);
    // Timed, 30 s before 21:00 quiet hours (by 21:10).
    const u = mat({ dinners: [tofuOn('2026-11-25', { prep: [{ ...marinate, hours: 1 }] })], dinnerTime: '22:10' });
    expect(keys(u, half('20:59'))).toEqual([]);
    // Timed, 30 s before its by time (14:00), quiet hours far away.
    expect(keys(mat(), half('13:59')).filter((k) => k.startsWith('timed:'))).toEqual([]);
    // Evening, 30 s before quiet hours.
    expect(keys(mat(), half('20:59')).filter((k) => k.startsWith('evening:'))).toEqual([]);
    // Exactly a minute left is still sent.
    expect(dueFor(u, at('20:59', '2026-11-25'))[0].ttlSeconds).toBe(60);
  });

  it('counts the TTL in real seconds across the spring-forward change', () => {
    // 2026-03-08: 02:00 jumps to 03:00 in Los Angeles. Evening at 01:00 with quiet hours off; E + 90 is 02:30,
    // which never happens on the clock, so the message lasts to 03:30 PDT: 90 min of real time after 01:00 PST.
    const u = mat({
      dinners: [chiliOn('2026-03-09')],
      prefs: { eveningTime: '01:00', quietStart: '08:00', quietEnd: '08:00' },
    });
    const m = dueFor(u, new Date('2026-03-08T09:00:00Z')); // 01:00 PST
    expect(m.map((x) => x.key)).toEqual(['evening:2026-03-09:wm-chili:meal-chili']);
    expect(m[0].ttlSeconds).toBe(90 * 60);
    // Timed after the change: marinate 4 h before a 08:00 dinner, by 04:00 PDT; at 03:30 PDT, 30 min are left.
    const t = mat({ dinners: [tofuOn('2026-03-08')], dinnerTime: '08:00', prefs: { quietStart: '08:00', quietEnd: '08:00' } });
    const timed = dueFor(t, new Date('2026-03-08T10:30:00Z')); // 03:30 PDT
    expect(timed.map((x) => x.key)).toEqual(['timed:2026-03-08:wm-tofu:meal-tofu:marinate']);
    expect(timed[0].ttlSeconds).toBe(30 * 60);
  });

  it('caps the evening window at midnight', () => {
    const u = mat({ prefs: { eveningTime: '23:30', quietStart: '08:00', quietEnd: '08:00' } });
    expect(keys(u, at('23:59', '2026-11-25'))).toEqual(['evening:2026-11-26:wm-chili:meal-chili']);
    expect(dueFor(u, at('23:45', '2026-11-25'))[0].ttlSeconds).toBe(15 * 60);
    expect(keys(u, at('00:10', '2026-11-26')).filter((k) => k.startsWith('evening:'))).toEqual([]);
  });

  it('sends one evening message per dinner tomorrow, and a timed one per item', () => {
    const two = mat({
      dinners: [chiliOn('2026-11-26'), chiliOn('2026-11-26', { weekMealId: 'wm-b' }), chiliOn('2026-11-25', { weekMealId: 'wm-today' })],
    });
    expect(keys(two, at('19:30', '2026-11-25'))).toEqual(['evening:2026-11-26:wm-chili:meal-chili', 'evening:2026-11-26:wm-b:meal-chili']);
    const m = dueFor(two, at('19:30', '2026-11-25'))[0];
    expect(m.tag).toBe(m.key);
    expect(m.title).toBe('Tomorrow: Slow-cooker three-bean chili');
    const t = dueFor(mat(), at('13:30', '2026-11-25')).find((x) => x.key.startsWith('timed:'))!;
    expect(t).toMatchObject({ key: 'timed:2026-11-25:wm-tofu:meal-tofu:marinate', tag: 'timed:2026-11-25:wm-tofu:meal-tofu:marinate', title: 'Marinate the tofu by 2:00 pm' });
  });

  it('keys differ for a different meal in the same week row, evening and timed', () => {
    const a = keys(mat({ dinners: [chiliOn('2026-11-26')] }), at('19:30', '2026-11-25'));
    const b = keys(mat({ dinners: [chiliOn('2026-11-26', { mealId: 'meal-other' })] }), at('19:30', '2026-11-25'));
    expect(a).toHaveLength(1);
    expect(b).toHaveLength(1);
    expect(a[0]).not.toBe(b[0]);
    const t = (mealId: string) => keys(mat({ dinners: [tofuOn('2026-11-25', { mealId })] }), at('13:30', '2026-11-25')).filter((k) => k.startsWith('timed:'));
    expect(t('meal-tofu')[0]).not.toBe(t('meal-other')[0]);
  });

  it('takes dinner_time in either form (M7)', () => {
    expect(keys(mat({ dinnerTime: '18:00:00' }), at('13:30', '2026-11-25'))).toEqual(keys(mat(), at('13:30', '2026-11-25')));
  });

  it('keys are stable, so a second run claims nothing new', () => {
    expect(keys(mat(), at('19:30', '2026-11-25'))).toEqual(keys(mat(), at('19:44', '2026-11-25')));
    expect(keys(mat(), at('19:30', '2026-11-25'))).toEqual(['evening:2026-11-26:wm-chili:meal-chili']);
  });
});

describe('inQuiet', () => {
  it.each([
    [0, '21:00', '07:00', true], [1260, '21:00', '07:00', true], [1259, '21:00', '07:00', false], [420, '21:00', '07:00', false], [419, '21:00', '07:00', true],
    [600, '09:00', '17:00', true], [1020, '09:00', '17:00', false], [600, '08:00', '08:00', false],
  ] as const)('inQuiet(%s, %s, %s) = %s', (m, s, e, want) => expect(inQuiet(m, s, e)).toBe(want));
});

describe('localNow', () => {
  it('uses the household’s clock, across the clock change and a week boundary', () => {
    expect(localNow(new Date('2026-11-01T09:30:00Z'), 'America/Los_Angeles')).toEqual({ date: '2026-11-01', tomorrow: '2026-11-02', minutes: 90 });
    expect(localNow(new Date('2026-11-29T04:00:00Z'), 'America/Los_Angeles')).toEqual({ date: '2026-11-28', tomorrow: '2026-11-29', minutes: 1200 });
    expect(localNow(new Date('2026-11-29T04:00:00Z'), 'Not/AZone').date).toBe('2026-11-28');
  });

  it('reads midnight as 0 and a month end correctly', () => {
    expect(localNow(new Date('2026-12-01T08:00:00Z'), 'America/Los_Angeles')).toEqual({ date: '2026-12-01', tomorrow: '2026-12-02', minutes: 0 });
    expect(localNow(new Date('2026-12-31T12:00:00Z'), 'Europe/Paris')).toEqual({ date: '2026-12-31', tomorrow: '2027-01-01', minutes: 780 });
  });
});

describe('openItems', () => {
  it('keeps items that are on and not done', () => {
    const d = chiliOn('2026-11-26', { prepDone: ['soak'] });
    expect(openItems(d).map((p) => p.id)).toEqual(['slow']);
    expect(openItems({ ...d, prepDone: [], prep: d.prep.map((p) => ({ ...p, on: p.id !== 'slow' })) }).map((p) => p.id)).toEqual(['soak']);
  });
});

describe('parseMaterial', () => {
  it('parses the SQL shape and drops a malformed person', () => {
    expect(parseMaterial([{ user_id: 'u1' }, rawOk]).map((u) => u.userId)).toEqual([rawOk.user_id]);
    expect(parseMaterial('nope')).toEqual([]);
    expect(parseMaterial([{ ...rawOk, dinners: [{ ...rawOk.dinners[0], prep: 'junk', prep_done: [1] }] }])[0].dinners[0]).toMatchObject({ prep: [], prepDone: [] });
  });

  it('drops only a malformed dinner, not the person', () => {
    const [u] = parseMaterial([{ ...rawOk, dinners: [{ week_meal_id: '', date: 'soon' }, rawOk.dinners[0], 'junk'] }]);
    expect(u.userId).toBe(rawOk.user_id);
    expect(u.dinners.map((d) => d.weekMealId)).toEqual([rawOk.dinners[0].week_meal_id]);
  });

  it('maps every field and normalises the times', () => {
    const [u] = parseMaterial([{ ...rawOk, dinner_time: '17:30:00', prefs: { ...rawOk.prefs, quiet_start: '22:00:00' } }]);
    expect(u).toEqual({
      userId: rawOk.user_id,
      timeZone: 'America/Los_Angeles',
      dinnerTime: '17:30',
      prefs: { eveningOn: true, eveningTime: '19:30', timedOn: true, quietStart: '22:00', quietEnd: '07:00' },
      subs: rawOk.subs,
      dinners: [
        {
          weekMealId: rawOk.dinners[0].week_meal_id,
          mealId: rawOk.dinners[0].meal_id,
          date: '2026-11-26',
          name: 'Slow-cooker three-bean chili',
          prep: rawOk.dinners[0].prep,
          prepDone: [],
        },
      ],
    });
    expect(parseMaterial([{ ...rawOk, dinner_time: null }])[0].dinnerTime).toBe('18:00');
    expect(parseMaterial([{ ...rawOk, prefs: { ...rawOk.prefs, evening_time: '7pm' } }])).toEqual([]);
    // Fix round 1 (ruling 3): a bad dinner drops only that dinner; the person stays.
    expect(parseMaterial([{ ...rawOk, dinners: [{ ...rawOk.dinners[0], date: 'Thursday' }] }])[0].dinners).toEqual([]);
  });
});
