import { beforeEach, describe, expect, it } from 'vitest';
import { tasksOf, watchedTimes, type Task } from '@/lib/cook/together';
import { nextStep, planNow } from '@/lib/cook/together-now';
import { clearTogether, fits, loadTogether, readTogetherParams, saveTogether, type TogetherPlace } from '@/lib/cook/together-store';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const N = '33333333-3333-4333-8333-333333333333';
const dishes: Task[][] = [
  tasksOf({ id: A, name: 'Chicken', steps: ['Season the chicken.', 'Bake for 40 minutes at 400°F.', 'Slice it.'], totalMinutes: 55 }, 0),
  tasksOf({ id: B, name: 'Rice', steps: ['Rinse the rice.', 'Simmer, covered, for 18 minutes.', 'Fluff it.'], totalMinutes: 25 }, 1),
];

describe('planNow (the plan this minute)', () => {
  const start = (): TogetherPlace => {
    const current = nextStep({ dishes, done: [], target: 1000, now: 900 });
    return { day: 'd', target: 1000, started: true, done: [], current };
  };

  it('waits for the planned start when the cook is early', () => {
    const place = start();
    expect(place.current?.from).toBeGreaterThan(900);
    expect(planNow({ dishes, place, now: 900 }).dinner).toBe(1000);
  });

  it('keeps dinner where it is while the step on screen is within its minutes, and moves it after', () => {
    const place = start();
    const from = place.current?.from as number;
    const hands = dishes[place.current?.dish as number][place.current?.index as number].hands;
    for (let m = from; m <= from + hands; m++) expect(planNow({ dishes, place, now: m }).dinner).toBe(1000);
    expect(planNow({ dishes, place, now: from + hands + 12 }).dinner).toBeGreaterThan(1005);
  });

  it('puts the step on screen first and everything else once', () => {
    const p = planNow({ dishes, place: start(), now: 900 });
    expect(p.tasks[0]).toBe(p.current);
    expect(new Set(p.tasks.map((t) => `${t.dish}:${t.index}`)).size).toBe(dishes.flat().length);
    expect(p.tasks).toHaveLength(dishes.flat().length);
  });

  it('is only waiting once every step is done', () => {
    const done = dishes.flat().map((t) => ({ dish: t.dish, index: t.index, at: 990 }));
    const p = planNow({ dishes, place: { target: 1000, done, current: null }, now: 995 });
    expect(p.tasks).toEqual([]);
    expect(p.dinner).toBe(1000);
  });
});

describe('watchedTimes (which times get a Start timer)', () => {
  it('leaves out what starts by itself with Next step', () => {
    expect(watchedTimes('Bake for 40 minutes.')).toEqual([]);
    expect(watchedTimes('Sauté for 7 minutes, stirring often.')).toHaveLength(1);
  });
});

describe('readTogetherParams', () => {
  it('reads a dinner with sides', () => {
    expect(readTogetherParams(`?meal=${A}&night=${N}&sides=${B}&at=18:00`)).toEqual({ nightId: N, mealIds: [A, B], at: '18:00' });
  });
  it('is null without a side, and drops what is not an id or a time', () => {
    expect(readTogetherParams(`?meal=${A}&night=${N}`)).toBeNull();
    expect(readTogetherParams(`?meal=${A}&night=${N}&sides=x,${A}`)).toBeNull();
    expect(readTogetherParams(`?meal=${A}&sides=${B}`)).toBeNull();
    expect(readTogetherParams(`?meal=${A}&night=${N}&sides=${B},${B},x&at=99:00`)).toEqual({ nightId: N, mealIds: [A, B], at: null });
  });
});

describe('the place kept on the phone', () => {
  const p = { nightId: N, mealIds: [A, B], at: null };
  const place: TogetherPlace = { day: '2026-12-24', target: 1000, started: true, done: [{ dish: 0, index: 0, at: 950 }], current: { dish: 1, index: 0, from: 951 } };
  beforeEach(() => {
    const kept = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => kept.get(k) ?? null,
        setItem: (k: string, v: string) => void kept.set(k, v),
        removeItem: (k: string) => void kept.delete(k),
      },
    });
  });

  it('comes back the same day only, and only for the same dishes', () => {
    saveTogether(p, place);
    expect(loadTogether(p, '2026-12-24')).toEqual(place);
    expect(loadTogether(p, '2026-12-25')).toBeNull();
    expect(loadTogether({ ...p, mealIds: [A] }, '2026-12-24')).toBeNull();
    clearTogether(p);
    expect(loadTogether(p, '2026-12-24')).toBeNull();
  });

  it('does not come back broken, or for a recipe whose steps are gone', () => {
    saveTogether(p, { ...place, done: [{ dish: 'x' }] } as unknown as TogetherPlace);
    expect(loadTogether(p, '2026-12-24')).toBeNull();
    expect(fits(place, dishes)).toBe(true);
    expect(fits({ ...place, current: { dish: 1, index: 40, from: 1 } }, dishes)).toBe(false);
  });
});
