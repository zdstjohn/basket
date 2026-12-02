import type { PrepItem } from '@/lib/domain/prep';
import type { PrepDinner, Prefs, UserMaterial } from '@/lib/reminders/due';

export const soak: PrepItem = { id: 'soak', kind: 'soak', text: 'Soak the dried beans', when: 'night_before', hours: null, on: true };
export const slow: PrepItem = { id: 'slow', kind: 'slow_cooker', text: 'Start the slow cooker', when: 'hours_before', hours: 8, on: true };
export const thaw: PrepItem = {
  id: 'thaw',
  kind: 'thaw',
  text: 'Move the chicken thighs from the freezer to the fridge',
  when: 'night_before',
  hours: null,
  on: true,
};
export const marinate: PrepItem = { id: 'marinate', kind: 'marinate', text: 'Marinate the tofu', when: 'hours_before', hours: 4, on: true };

const ZONE = 'America/Los_Angeles';

/** The instant of a local wall-clock time in America/Los_Angeles. */
export function at(hhmm: string, date: string): Date {
  const [h, m] = hhmm.split(':').map(Number);
  const wall = Date.parse(`${date}T00:00:00Z`) + (h * 60 + m) * 60_000;
  const parts = (t: number): number => {
    const f = new Intl.DateTimeFormat('en-US', {
      timeZone: ZONE,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).formatToParts(new Date(t));
    const g = (k: string): number => Number(f.find((p) => p.type === k)!.value);
    return Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'));
  };
  let t = wall;
  for (let i = 0; i < 3; i++) t = wall - (parts(t) - t);
  return new Date(t);
}

export const tofuOn = (date: string, over: Partial<PrepDinner> = {}): PrepDinner => ({
  weekMealId: 'wm-tofu',
  mealId: 'meal-tofu',
  date,
  name: 'Crispy sesame tofu',
  prep: [marinate],
  prepDone: [],
  ...over,
});

export const chiliOn = (date: string, over: Partial<PrepDinner> = {}): PrepDinner => ({
  weekMealId: 'wm-chili',
  mealId: 'meal-chili',
  date,
  name: 'Slow-cooker three-bean chili',
  prep: [soak, slow],
  prepDone: [],
  ...over,
});

export const tofuDoneOn = (date: string): PrepDinner => tofuOn(date, { prepDone: ['marinate'] });

export const defaultPrefs: Prefs = { eveningOn: true, eveningTime: '19:30', timedOn: true, quietStart: '21:00', quietEnd: '07:00' };

export function mat(
  o: { prefs?: Partial<Prefs>; dinnerTime?: string; done?: string[]; itemsOff?: string[]; dinners?: PrepDinner[] } = {},
): UserMaterial {
  const off = new Set(o.itemsOff ?? []);
  const chili = chiliOn('2026-11-26', { prepDone: o.done ?? [] });
  const dinners = o.dinners ?? [
    tofuOn('2026-11-25'),
    { ...chili, prep: chili.prep.map((p) => (off.has(p.id) ? { ...p, on: false } : p)) },
  ];
  return {
    userId: 'user-1',
    timeZone: ZONE,
    dinnerTime: o.dinnerTime ?? '18:00',
    prefs: { ...defaultPrefs, ...o.prefs },
    subs: [{ endpoint: 'https://fcm.googleapis.com/fcm/send/abc', p256dh: 'BPk', auth: 'au' }],
    dinners,
  };
}

export const dinnersWith = (done: string[]): PrepDinner[] => mat({ done }).dinners;

/** One person in the exact shape reminders_material returns. */
export const rawOk = {
  user_id: '6f1c2a9e-1d2b-4c3d-8e4f-5a6b7c8d9e0f',
  time_zone: 'America/Los_Angeles',
  dinner_time: '18:00',
  prefs: { evening_on: true, evening_time: '19:30', timed_on: true, quiet_start: '21:00', quiet_end: '07:00' },
  subs: [{ endpoint: 'https://fcm.googleapis.com/fcm/send/abc', p256dh: 'BPk', auth: 'au' }],
  dinners: [
    {
      week_meal_id: '0e3b6f2a-0000-4000-8000-000000000001',
      meal_id: '0e3b6f2a-0000-4000-8000-000000000002',
      date: '2026-11-26',
      name: 'Slow-cooker three-bean chili',
      prep: [soak, slow] as unknown,
      prep_done: [] as unknown,
    },
  ],
};
