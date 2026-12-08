import { describe, expect, it } from 'vitest';
import {
  addTime,
  clock,
  durationWords,
  findTimes,
  isDone,
  markRung,
  moreLabel,
  parseTimers,
  secondsLeft,
  startTimer,
  timerName,
  toRing,
  type Timer,
} from '@/lib/cook/timers';

describe('cook timers', () => {
  it.each([
    ['Cook until soft, about 8 minutes.', [[480, '8 min']]],
    ['Simmer for 20 min.', [[1200, '20 min']]],
    ['Bake for 1 hour 15 minutes.', [[4500, '1 hr 15 min']]],
    ['Bake 1 hour and 15 minutes.', [[4500, '1 hr 15 min']]],
    ['Let it rise 1½ hours.', [[5400, '1 hr 30 min']]],
    ['Rest for 1 1/2 hours.', [[5400, '1 hr 30 min']]],
    ['Chill for an hour.', [[3600, '1 hr']]],
    ['Chill for an hour and a half.', [[5400, '1 hr 30 min']]],
    ['Stir for a minute.', [[60, '1 min']]],
    ['Toast until golden, 2 to 3 minutes.', [[120, '2 min']]],
    ['Broil 2–3 min per side.', [[120, '2 min']]],
    ['Blanch for 30 seconds.', [[30, '30 sec']]],
    ['Simmer for 90 seconds.', [[90, '90 sec']]],
    ['Simmer for 1 1/2 minutes.', [[90, '90 sec']]],
    ['Roast at 425°F for 12 minutes.', [[720, '12 min']]],
    ['Heat the oven to 350 degrees.', []],
    ['Use a 5-quart pot. Serves 4 to 6.', []],
    ['Soak the beans overnight.', []],
    ['Marinate for 24 hours.', []],
    ['Sear 3 minutes, flip, and cook 3 minutes more.', [[180, '3 min']]],
    [
      'Cook 5 minutes, add garlic, cook 1 minute, then simmer 20 minutes and rest 10 minutes.',
      [
        [300, '5 min'],
        [60, '1 min'],
        [1200, '20 min'],
      ],
    ],
  ])('findTimes(%s)', (step, want) => expect(findTimes(step).map((t) => [t.seconds, t.label])).toEqual(want));

  it('says where each time starts', () => expect(findTimes('Simmer for 20 min.')[0].at).toBe(11));

  it('names a timer from the cooking word before it', () => {
    const s = 'Bring to a boil, then lower the heat and simmer for 20 minutes.';
    expect(timerName(s, findTimes(s)[0].at, 2)).toBe('Simmer');
    expect(timerName('Leave for 10 minutes.', findTimes('Leave for 10 minutes.')[0].at, 4)).toBe('Step 5');
    const b = 'Keep it simmering for 10 minutes.';
    expect(timerName(b, findTimes(b)[0].at, 0)).toBe('Simmer');
    const c = 'Once baked, rest 10 minutes.';
    expect(timerName(c, findTimes(c)[0].at, 0)).toBe('Rest');
  });

  it.each([
    [1200, '20 minutes'],
    [60, '1 minute'],
    [30, '30 seconds'],
    [4500, '1 hour 15 minutes'],
  ])('durationWords(%s)', (s, w) => expect(durationWords(s)).toBe(w));

  const T = (id: string, seconds: number, stepIndex: number | null = 0) => ({
    id,
    mealId: 'm',
    mealName: 'Soup',
    name: 'Cook',
    stepIndex,
    seconds,
  });

  it('keeps at most six', () => {
    let list: Timer[] = [];
    for (let i = 0; i < 6; i++) list = startTimer(list, T(`t${i}`, 60, i), 1000) as Timer[];
    expect(startTimer(list, T('t6', 60, 6), 1000)).toBe('full');
  });

  it('replaces a timer started again with the same id', () => {
    const a = startTimer([], T('a', 60), 0) as Timer[];
    const b = startTimer(a, T('a', 120), 1000) as Timer[];
    expect(b).toHaveLength(1);
    expect(b[0].endsAt).toBe(121_000);
  });

  it('counts from the saved end time, whatever happened in between', () => {
    const [t] = startTimer([], T('a', 1200, 2), 1_000_000) as Timer[];
    expect(secondsLeft(t, 1_440_000)).toBe(760);
    expect(clock(760)).toBe('12:40');
    expect(secondsLeft(t, 99_000_000)).toBe(0);
    expect(isDone(t, 2_200_000)).toBe(true);
    expect(clock(3725)).toBe('1:02:05');
    expect(clock(42)).toBe('0:42');
  });

  it('rings a finished timer once, even across a reload', () => {
    const [t] = startTimer([], T('a', 60), 0) as Timer[];
    expect(toRing([t], 30_000)).toEqual([]);
    expect(toRing([t], 61_000).map((x) => x.id)).toEqual(['a']);
    const rung = markRung([t], ['a']);
    expect(toRing(parseTimers(JSON.parse(JSON.stringify(rung)), 70_000), 70_000)).toEqual([]);
  });

  it('adds a minute to short timers and five to long ones, from now if it already rang', () => {
    const [short] = startTimer([], T('a', 120), 0) as Timer[];
    expect(moreLabel(short)).toBe('1 more minute');
    expect(addTime([short], 'a', 500_000)[0]).toMatchObject({ endsAt: 560_000, rang: false });
    const [long] = startTimer([], T('b', 1200), 0) as Timer[];
    expect(moreLabel(long)).toBe('5 more minutes');
    expect(addTime([long], 'b', 600_000)[0].endsAt).toBe(1_500_000);
  });

  it('throws away a broken or stale saved list', () => {
    const ok = { ...T('b', 60, null), endsAt: 5000 };
    expect(parseTimers('nope', 0)).toEqual([]);
    expect(parseTimers([{ id: 'a' }, ok], 6000)).toHaveLength(1);
    expect(parseTimers([{ ...ok, rang: true }], 5000 + 3_600_001)).toEqual([]);
  });
});
