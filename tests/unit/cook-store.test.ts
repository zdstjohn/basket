// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Meal, Person } from '@/lib/domain/types';
import type { Timer } from '@/lib/cook/timers';
import { clearPlace, COOK_KEY_PATTERN, loadCook, loadPlace, loadTimers, saveCook, savePlace, saveTimers, type CookSnapshot } from '@/lib/cook/store';

const meal: Meal = {
  id: 'm1',
  name: 'Tacos',
  baseServings: 4,
  ingredients: [{ canonical: 'beef', amount: 1, unit: 'lb', role: 'meat' }],
  vegSwap: null,
  everyoneVegetarian: false,
  isFavorite: false,
};
const people: Person[] = [{ id: 'p1', name: 'Mom', age: 38, diet: 'vegetarian', appetite: 1, dislikes: [] }];
const snap: CookSnapshot = {
  v: 1, mealId: 'm1', meal, steps: ['Brown the beef.'], totalMinutes: 30, sourceUrl: null, sourceName: null, people, servingsOverride: null, needsFacts: false,
};
const t = (id: string, endsAt: number): Timer => ({ id, mealId: 'm1', mealName: 'Tacos', name: 'Simmer', stepIndex: 1, seconds: 600, endsAt, rang: false });

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('cook store', () => {
  it('round-trips a snapshot and refuses another meal’s or another version’s', () => {
    expect(saveCook(snap)).toBe(true);
    expect(loadCook('m1')).toEqual(snap);
    expect(loadCook('other')).toBeNull();
    localStorage.setItem('cook:x', JSON.stringify({ savedAt: Date.now(), value: { v: 0, mealId: 'x' } }));
    expect(loadCook('x')).toBeNull();
    localStorage.setItem('cook:y', JSON.stringify({ savedAt: Date.now(), value: { ...snap, mealId: 'y', meal: 'junk' } }));
    expect(loadCook('y')).toBeNull();
    localStorage.setItem('cook:z', JSON.stringify({ savedAt: Date.now(), value: { ...snap, mealId: 'z', people: 'junk' } }));
    expect(loadCook('z')).toBeNull();
  });

  type Bag = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  it.each<[string, (o: Bag) => Bag]>([
    ['a different meal id inside', (o) => ({ ...o, meal: { ...o.meal, id: 'other' } })],
    ['steps that are not strings', (o) => ({ ...o, steps: [1, 2] })],
    ['steps that are not a list', (o) => ({ ...o, steps: 'Brown it.' })],
    ['totalMinutes as text', (o) => ({ ...o, totalMinutes: '30' })],
    ['servingsOverride as text', (o) => ({ ...o, servingsOverride: 'four' })],
    ['sourceUrl as a number', (o) => ({ ...o, sourceUrl: 3 })],
    ['needsFacts missing', (o) => ({ ...o, needsFacts: undefined })],
    ['baseServings as text', (o) => ({ ...o, meal: { ...o.meal, baseServings: '4' } })],
    ['everyoneVegetarian missing', (o) => ({ ...o, meal: { ...o.meal, everyoneVegetarian: undefined } })],
    ['an ingredient with no amount', (o) => ({ ...o, meal: { ...o.meal, ingredients: [{ canonical: 'beef', unit: 'lb', role: 'meat' }] } })],
    ['an ingredient with an unknown role', (o) => ({ ...o, meal: { ...o.meal, ingredients: [{ canonical: 'beef', amount: 1, unit: 'lb', role: 'x' }] } })],
    ['a bad vegSwap', (o) => ({ ...o, meal: { ...o.meal, vegSwap: { canonical: 'tofu' } } })],
    ['a bad personChange', (o) => ({ ...o, meal: { ...o.meal, personChanges: [{ personId: 'p1' }] } })],
    ['a person with no dislikes list', (o) => ({ ...o, people: [{ ...o.people[0], dislikes: undefined }] })],
    ['a person with an odd diet', (o) => ({ ...o, people: [{ ...o.people[0], diet: 'keto' }] })],
    ['a person with age as text', (o) => ({ ...o, people: [{ ...o.people[0], age: '38' }] })],
    ['a person with bad allergies', (o) => ({ ...o, people: [{ ...o.people[0], allergies: [1] }] })],
  ])('drops a snapshot with %s', (_name, bad) => {
    localStorage.setItem('cook:m1', JSON.stringify({ savedAt: Date.now(), value: bad(JSON.parse(JSON.stringify(snap))) }));
    expect(loadCook('m1')).toBeNull();
  });

  it('keeps a snapshot whose optional fields are present and well formed', () => {
    const full: CookSnapshot = {
      ...snap,
      steps: null,
      meal: { ...meal, vegSwap: { canonical: 'tofu', amountPerServing: 50, unit: 'g', role: 'veg_protein' }, personChanges: [{ personId: 'p1', food: 'beef', action: 'leave_out' }] },
      people: [{ ...people[0], allergies: ['peanuts'] }],
      servingsOverride: 6,
      needsFacts: true,
    };
    expect(saveCook(full)).toBe(true);
    expect(loadCook('m1')).toEqual(full);
  });

  it('says when the recipe could not be kept', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    expect(saveCook(snap)).toBe(false);
  });

  it('forgets the place the next day', () => {
    savePlace('m', 3, '2026-12-01');
    expect(loadPlace('m', '2026-12-01')).toBe(3);
    expect(loadPlace('m', '2026-12-02')).toBeNull();
    clearPlace('m');
    expect(loadPlace('m', '2026-12-01')).toBeNull();
  });

  it('drops a malformed place', () => {
    localStorage.setItem('cook-place:m', JSON.stringify({ savedAt: Date.now(), value: { day: '2026-12-01', step: -1 } }));
    expect(loadPlace('m', '2026-12-01')).toBeNull();
  });

  it('keeps one timer list for every recipe and drops junk', () => {
    const t1 = t('a', 2_000_000), t2 = t('b', 3_000_000);
    saveTimers([t1, t2]);
    expect(loadTimers(t1.endsAt - 1000)).toEqual([t1, t2]);
    localStorage.setItem('cook-timers', '{bad');
    expect(loadTimers(0)).toEqual([]);
  });

  it('never throws when storage is unavailable', () => {
    const boom = () => {
      throw new Error('off');
    };
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(boom);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(boom);
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(boom);
    expect(saveCook(snap)).toBe(false);
    expect(loadCook('m1')).toBeNull();
    expect(() => savePlace('m', 1, 'd')).not.toThrow();
    expect(loadPlace('m', 'd')).toBeNull();
    expect(() => clearPlace('m')).not.toThrow();
    expect(() => saveTimers([])).not.toThrow();
    expect(loadTimers(0)).toEqual([]);
  });

  it('matches only cook keys', () => {
    for (const k of ['cook:a', 'cook-place:a', 'cook-timers', 'cook-steps:a']) expect(COOK_KEY_PATTERN.test(k)).toBe(true);
    for (const k of ['cookie-notice', 'basket:look']) expect(COOK_KEY_PATTERN.test(k)).toBe(false);
  });
});
