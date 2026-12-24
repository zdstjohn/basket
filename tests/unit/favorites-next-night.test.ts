import { beforeEach, describe, expect, it, vi } from 'vitest';

const listWeekMeals = vi.fn();
const getOrCreateWeek = vi.fn();
const addWeekMeals = vi.fn();
vi.mock('@/lib/db/queries/weeks', () => ({
  listWeekMeals: (...a: unknown[]) => listWeekMeals(...a),
  getOrCreateWeek: (...a: unknown[]) => getOrCreateWeek(...a),
}));
vi.mock('@/lib/db/queries/plan', () => ({ addWeekMeals: (...a: unknown[]) => addWeekMeals(...a) }));

import { addToNextOpenNight } from '@/lib/week/next-night';

const household = { id: 'h', week_start: 'sun', time_zone: 'America/Los_Angeles', slots: ['dinner'] } as never;
const FRIDAY = new Date('2026-12-18T20:00:00Z'); // Friday noon, Los Angeles; the week began Sunday the 13th
const on = (day: string) => ({ day, slot: 'dinner', meal_id: `m-${day}` });
const added = (day: string) => ({ added: [{ id: 'x', day, mealId: 'm' }], skipped: [], alreadyPlanned: [] });

describe('addToNextOpenNight (Favorites "+"; audit Dec 21)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getOrCreateWeek.mockResolvedValue({ id: 'w', week_start: '2026-12-13' });
  });

  it('never picks a night that has passed: on Friday, tonight, not the empty Sunday', async () => {
    listWeekMeals.mockResolvedValue([]);
    addWeekMeals.mockResolvedValue(added('fri'));
    expect(await addToNextOpenNight({} as never, household, 'm', FRIDAY)).toEqual({ day: 'fri', next: false });
    expect(addWeekMeals.mock.calls[0][1]).toEqual({ householdId: 'h', weekId: 'w', slot: 'dinner', rows: [{ day: 'fri', mealId: 'm' }] });
  });

  it('goes on to next week when every night left has a dinner, even with empty nights earlier in this one', async () => {
    getOrCreateWeek.mockImplementation(async (_sb, _h, start: string) => ({ id: start, week_start: start }));
    listWeekMeals.mockImplementation(async (_sb, id: string) => (id === '2026-12-13' ? [on('fri'), on('sat')] : [on('sun')]));
    addWeekMeals.mockResolvedValue(added('mon'));
    expect(await addToNextOpenNight({} as never, household, 'm', FRIDAY)).toEqual({ day: 'mon', next: true });
    expect(addWeekMeals.mock.calls[0][1]).toEqual({ householdId: 'h', weekId: '2026-12-20', slot: 'dinner', rows: [{ day: 'mon', mealId: 'm' }] });
  });

  it('is null when both weeks are full', async () => {
    listWeekMeals.mockResolvedValue(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].map(on));
    expect(await addToNextOpenNight({} as never, household, 'm', FRIDAY)).toBeNull();
    expect(addWeekMeals).not.toHaveBeenCalled();
  });

  it('a night another phone just filled is never replaced: it goes on the next one', async () => {
    listWeekMeals.mockResolvedValueOnce([]).mockResolvedValueOnce([on('fri')]);
    addWeekMeals.mockResolvedValueOnce({ added: [], skipped: ['fri'], alreadyPlanned: [] }).mockResolvedValueOnce(added('sat'));
    expect(await addToNextOpenNight({} as never, household, 'm', FRIDAY)).toEqual({ day: 'sat', next: false });
  });

  it('gives up with an error rather than looping', async () => {
    listWeekMeals.mockResolvedValue([]);
    addWeekMeals.mockResolvedValue({ added: [], skipped: ['fri'], alreadyPlanned: [] });
    await expect(addToNextOpenNight({} as never, household, 'm', FRIDAY)).rejects.toThrow();
    expect(addWeekMeals.mock.calls.length).toBeLessThanOrEqual(7);
  });
});
