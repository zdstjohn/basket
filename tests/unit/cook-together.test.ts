import { describe, expect, it } from 'vitest';
import { clockAt, hhmmAt, ovenHeat, ovenNote, plan, planFrom, shortTitle, tasksOf, taskDetail, timelineRows, todayAt, type DishInput, type Plan, type Task } from '@/lib/cook/together';

const RATATOUILLE: DishInput = {
  id: 'r', name: 'Ratatouille with Brie', totalMinutes: 55,
  steps: ['Heat the oven to 375°F. Slice the vegetables ¼ inch thick.', 'Stand the slices in an oiled dish, tucking Brie between them.', 'Bake 40 minutes, until the edges brown. Rest 5 minutes.'],
};
const PILAF: DishInput = {
  id: 'p', name: 'Broccolini quinoa pilaf', totalMinutes: 30,
  steps: ['Rinse the quinoa and bring it to a boil in 2 cups of water.', 'Simmer 15 minutes, covered.', 'Cook the broccolini in olive oil for 7 minutes, until the edges char.', 'Toss everything together.'],
};
const BREAD: DishInput = {
  id: 'b', name: 'Garlic bread', totalMinutes: 15,
  steps: ['Mix the butter and garlic, and spread it on the bread.', 'Bake 10 minutes at 375°F, until the edges brown.'],
};
const three = [RATATOUILLE, PILAF, BREAD].map(tasksOf);

/** The rules every plan keeps, whatever order it chose. */
function keepsRules(p: Plan, now: number) {
  const byStart = [...p.tasks].sort((a, b) => a.start - b.start);
  for (let i = 0; i < byStart.length; i++) {
    expect(byStart[i].start).toBeGreaterThanOrEqual(now);
    if (i > 0) expect(byStart[i].start).toBeGreaterThanOrEqual(byStart[i - 1].start + byStart[i - 1].hands);
  }
  for (const d of new Set(p.tasks.map((t) => t.dish))) {
    const mine = p.tasks.filter((t) => t.dish === d).sort((a, b) => a.index - b.index);
    for (let i = 1; i < mine.length; i++) expect(mine[i].start).toBeGreaterThanOrEqual(mine[i - 1].start + mine[i - 1].hands + mine[i - 1].alone);
    const last = mine[mine.length - 1];
    expect(last.start + last.hands + last.alone).toBeLessThanOrEqual(p.dinner);
  }
}

describe('tasksOf', () => {
  it('splits what follows a bake into its own thing to do', () => {
    const t = tasksOf(RATATOUILLE, 0);
    expect(t.map((x) => x.text)).toEqual(['Heat the oven to 375°F.', 'Slice the vegetables ¼ inch thick.', RATATOUILLE.steps![1], 'Bake 40 minutes, until the edges brown.', 'Rest 5 minutes.']);
    expect(t.slice(1).map((x) => x.alone)).toEqual([0, 0, 40, 5]);
    expect(t.map((x) => x.oven)).toEqual([null, null, null, 375, null]);
    // The oven has ten minutes to get hot before the bake.
    expect(t.slice(0, 3).reduce((n, x) => n + x.hands + x.alone, 0)).toBeGreaterThanOrEqual(10);
    // 55 minutes, 45 of them named: about ten are yours.
    expect(t.reduce((n, x) => n + x.hands, 0)).toBeGreaterThanOrEqual(9);
    expect(t.reduce((n, x) => n + x.hands, 0)).toBeLessThanOrEqual(12);
  });
  it('knows what holds the cook and what does not', () => {
    const one = (step: string) => tasksOf({ id: 'x', name: 'X', steps: [step], totalMinutes: null }, 0)[0];
    expect(one('Simmer for 20 minutes.')).toMatchObject({ alone: 20 });
    expect(one('Cover and cook for 12 minutes.')).toMatchObject({ alone: 12 });
    expect(one('Let the dough stand 10 minutes.')).toMatchObject({ alone: 10 });
    expect(one('Simmer 10 minutes, stirring constantly.')).toMatchObject({ alone: 0 });
    expect(one('Fry the fish 4 minutes per side.')).toMatchObject({ alone: 0 });
    expect(one('Fry the fish 4 minutes per side.').hands).toBeGreaterThanOrEqual(8);
    expect(one('Sauté the onion for 5 minutes.').alone).toBe(0);
    expect(one('Boil 1 minute.').alone).toBe(0);
  });
  it('a recipe with no steps is one thing that takes its whole time', () => {
    expect(tasksOf({ id: 'x', name: 'slaw', steps: null, totalMinutes: 20 }, 1)).toMatchObject([{ dish: 1, hands: 20, alone: 0, title: 'Make the slaw' }]);
    expect(tasksOf({ id: 'x', name: 'slaw', steps: [], totalMinutes: null }, 0)[0].hands).toBe(15);
  });
});

describe('plan', () => {
  const at = 1080;
  it('ends every dish by dinner and never needs two pairs of hands', () => {
    const p = plan({ left: three, ready: [null, null, null], target: at, now: 0 });
    expect(p.dinner).toBe(at);
    keepsRules(p, 0);
    // The ratatouille leads, and nothing waits long for the others.
    expect(p.tasks[0].dish).toBe(0);
    expect(p.tasks[0].start).toBeGreaterThanOrEqual(at - 75);
    for (const d of [0, 1, 2]) {
      const last = p.tasks.filter((t) => t.dish === d).at(-1)!;
      expect(at - (last.start + last.hands + last.alone)).toBeLessThanOrEqual(10);
    }
  });
  it('gives the same plan every time', () => {
    const go = () => plan({ left: three, ready: [null, null, null], target: at, now: 0 });
    expect(go()).toEqual(go());
  });
  it('moves dinner when there is not enough time left', () => {
    const p = plan({ left: three, ready: [null, null, null], target: at, now: at - 30 });
    expect(p.dinner).toBeGreaterThan(at);
    keepsRules(p, at - 30);
    expect(p.tasks[0].start).toBe(at - 30);
  });
  it('one dish alone runs straight through', () => {
    const p = plan({ left: [three[0]], ready: [null], target: at, now: 0 });
    keepsRules(p, 0);
    const last = p.tasks.at(-1)!;
    expect(last.start + last.hands + last.alone).toBe(at);
  });
  it('keeps the rules on many made-up dinners', () => {
    let s = 3;
    const rnd = (n: number) => ((s = (s * 48271) % 2147483647) % n);
    for (let k = 0; k < 40; k++) {
      const left: Task[][] = Array.from({ length: 2 + rnd(3) }, (_, dish) =>
        Array.from({ length: 1 + rnd(6) }, (_, index) => ({ dish, index, stepIndex: index, text: 'x', title: 'x', hands: 1 + rnd(12), alone: rnd(2) ? rnd(45) : 0, verb: 'x', oven: null })),
      );
      const now = at - rnd(120);
      const p = plan({ left, ready: left.map(() => null), target: at, now });
      expect(p.tasks).toHaveLength(left.reduce((n, l) => n + l.length, 0));
      keepsRules(p, now);
    }
  });
});

describe('planFrom', () => {
  const at = 1080;
  it('running late moves dinner, but what is in the oven still comes out on time', () => {
    const first = planFrom({ dishes: three, done: [], target: at, now: 0 });
    const bake = first.tasks.find((t) => t.dish === 0 && t.index === 3)!;
    const out = bake.start + bake.hands + bake.alone;
    // Everything up to the bake went to plan; then nothing happened until 14 minutes before dinner.
    const done = first.tasks.filter((t) => t.start <= bake.start).map((t) => ({ dish: t.dish, index: t.index, at: t.start + t.hands }));
    const now = at - 14;
    const p = planFrom({ dishes: three, done, target: at, now });
    expect(p.dinner).toBeGreaterThan(at);
    const rest = p.tasks.find((t) => t.dish === 0)!;
    expect(rest.start).toBeLessThanOrEqual(Math.max(out, now) + 2);
  });
  it('follows a timer that was given more time', () => {
    const dishes = [tasksOf(RATATOUILLE, 0)];
    const done = [0, 1, 2, 3].map((index) => ({ dish: 0, index, at: 1000 + index }));
    const p = planFrom({ dishes, done, target: 1048, now: 1004, readyAt: () => 1052 });
    expect(p.tasks[0].start).toBeGreaterThanOrEqual(1052);
    expect(p.dinner).toBeGreaterThanOrEqual(1058);
    expect(p.dinner).toBeLessThanOrEqual(1060);
  });
  it('with only a bake left to finish, dinner waits for it', () => {
    const dishes = [tasksOf(BREAD, 0)];
    expect(planFrom({ dishes, done: [{ dish: 0, index: 0, at: 95 }, { dish: 0, index: 1, at: 100 }], target: 105, now: 101 })).toEqual({ tasks: [], dinner: 110 });
  });
});

describe('timelineRows', () => {
  it('says when there is time to sit down, and ticks what is done', () => {
    const p = planFrom({ dishes: three, done: [], target: 1080, now: 0 });
    const rows = timelineRows(three, [], p);
    expect(rows.some((r) => r.kind === 'free' && r.minutes >= 10)).toBe(true);
    expect(rows[0].lanes).toEqual(['hands', null, null]);
    const done = [{ dish: 0, index: 0, at: 1020 }];
    const later = timelineRows(three, done, planFrom({ dishes: three, done, target: 1080, now: 1020 }));
    expect(later[0]).toMatchObject({ kind: 'task', done: true });
    expect(later.filter((r) => r.kind === 'task')).toHaveLength(three.flat().length);
  });
});

describe('words', () => {
  it('shortens a long step at a natural pause', () => {
    expect(shortTitle('Rest 5 minutes.')).toBe('Rest 5 minutes');
    expect(shortTitle('Stand the slices in an oiled dish, tucking Brie between them.')).toBe('Stand the slices in an oiled dish');
    expect(shortTitle('word '.repeat(40)).length).toBeLessThanOrEqual(60);
  });
  it('says how long and who waits', () => {
    const [mix, bake] = tasksOf(BREAD, 0);
    expect(taskDetail(mix, 'Garlic bread')).toMatch(/^Garlic bread, \d+ min$/);
    expect(taskDetail({ ...bake, hands: 1 }, 'Garlic bread')).toBe('Garlic bread, 10 min on its own');
    expect(taskDetail({ ...bake, hands: 5, alone: 75 }, 'Garlic bread')).toBe('Garlic bread, 5 min, then 1 hr 15 min on its own');
  });
  it('the oven: shared, or fought over', () => {
    const mk = (dish: number, oven: number, start: number) => ({ dish, index: 0, stepIndex: 0, text: '', title: '', hands: 1, alone: 30, verb: 'Bake', oven, start });
    expect(ovenNote([mk(0, 375, 0), mk(1, 375, 10)], ['A', 'B'])).toBe('A and B share the oven at 375°F.');
    expect(ovenNote([mk(0, 350, 0), mk(1, 425, 10)], ['A', 'B'])).toContain('at the same time');
    expect(ovenNote([mk(0, 350, 0), mk(1, 425, 60)], ['A', 'B'])).toBeNull();
    expect(ovenHeat(RATATOUILLE)).toBe(375);
    expect(ovenHeat(PILAF)).toBeNull();
  });
  it('reads and writes the household’s clock', () => {
    const now = Date.UTC(2026, 11, 24, 1, 5) / 60_000; // 5:05 PM in Los Angeles
    const six = todayAt('18:00', now, 'America/Los_Angeles');
    expect(six - now).toBe(55);
    expect(clockAt(six, 'America/Los_Angeles')).toBe('6:00');
    expect(hhmmAt(six, 'America/Los_Angeles')).toBe('18:00');
  });
});
