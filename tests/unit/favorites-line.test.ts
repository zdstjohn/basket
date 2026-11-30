import { expect, it } from 'vitest';
import { madeLines, mealLine, searchLine, type Dinner, type Verdict } from '@/lib/domain/verdicts';

const TODAY = '2026-11-24';
const up = { a: 'up', b: 'up', c: 'up' } as const;

const verdict = (mealId: string, eatenOn: string, votes: Verdict['votes'] = { ...up }): Verdict => ({
  mealId,
  eatenOn,
  status: 'answered',
  votes,
});

it('a linked meal with a past dinner and an answer reads "You’ve made this." with the answer and the date', () => {
  const meals = [{ id: 'm1', source_url: 'https://example.test/tacos' }];
  const dinners: Dinner[] = [{ mealId: 'm1', date: '2026-11-22' }];
  const lines = madeLines(meals, [verdict('m1', '2026-11-22')], dinners, TODAY);
  expect(lines.get('https://example.test/tacos')).toBe('You’ve made this. Everyone liked it · last had Nov 22');
  expect(lines.size).toBe(1);
});

it('a linked meal only planned for tomorrow, or for today, has no line', () => {
  const meals = [{ id: 'm1', source_url: 'https://example.test/tacos' }];
  const dinners: Dinner[] = [
    { mealId: 'm1', date: '2026-11-25' },
    { mealId: 'm1', date: TODAY },
  ];
  expect(madeLines(meals, [], dinners, TODAY).size).toBe(0);
});

it('a meal with no link has no line, however often it was eaten', () => {
  const meals = [{ id: 'm1', source_url: null }];
  const dinners: Dinner[] = [{ mealId: 'm1', date: '2026-11-22' }];
  expect(madeLines(meals, [verdict('m1', '2026-11-22')], dinners, TODAY).size).toBe(0);
});

it('a past dinner with no answer still says it was made, with its date', () => {
  const meals = [{ id: 'm1', source_url: 'https://example.test/tacos' }];
  const dinners: Dinner[] = [{ mealId: 'm1', date: '2026-11-20' }];
  expect(madeLines(meals, [], dinners, TODAY).get('https://example.test/tacos')).toBe('You’ve made this. Last had Nov 20');
});

it('the newest answer where somebody tried it is the one shown', () => {
  const meals = [{ id: 'm1', source_url: 'https://example.test/tacos' }];
  const dinners: Dinner[] = [
    { mealId: 'm1', date: '2026-11-23' },
    { mealId: 'm1', date: '2026-11-22' },
  ];
  const verdicts = [
    verdict('m1', '2026-11-23', { a: 'up', b: 'down', c: 'down', d: 'down', e: 'up' }),
    verdict('m1', '2026-11-22'),
  ];
  expect(madeLines(meals, verdicts, dinners, TODAY).get('https://example.test/tacos')).toBe(
    'You’ve made this. 2 of 5 liked it · last had Nov 23',
  );
});

it('with no words, "Last had" starts its own sentence; a skipped dinner has no words', () => {
  const meals = [{ id: 'm1', source_url: 'https://example.test/tacos' }];
  const dinners: Dinner[] = [{ mealId: 'm1', date: '2026-11-20' }];
  const skipped: Verdict = { mealId: 'm1', eatenOn: '2026-11-20', status: 'skipped', votes: {} };
  expect(madeLines(meals, [skipped], dinners, TODAY).get('https://example.test/tacos')).toBe('You’ve made this. Last had Nov 20');
  expect(searchLine({ verdict: skipped, lastHad: '2026-11-20' })).toBe('You’ve made this. Last had Nov 20');
  // Nobody tried it: no words either.
  expect(searchLine({ verdict: verdict('m1', '2026-11-20', { a: 'skip' }), lastHad: '2026-11-20' })).toBe(
    'You’ve made this. Last had Nov 20',
  );
  expect(searchLine({ verdict: verdict('m1', '2026-11-20'), lastHad: '2026-11-20' })).toBe(
    'You’ve made this. Everyone liked it · last had Nov 20',
  );
});

it('same link, newer meal not answered yet: the older meal’s words stay, with the newer date', () => {
  const meals = [
    { id: 'old', source_url: 'https://example.test/tacos' },
    { id: 'new', source_url: 'https://example.test/tacos' },
  ];
  const dinners: Dinner[] = [
    { mealId: 'old', date: '2026-11-10' },
    { mealId: 'new', date: '2026-11-21' },
  ];
  const verdicts = [verdict('old', '2026-11-10', { a: 'down', b: 'up' })];
  for (const order of [meals, [...meals].reverse()]) {
    expect(madeLines(order, verdicts, dinners, TODAY).get('https://example.test/tacos')).toBe(
      'You’ve made this. 1 of 2 liked it · last had Nov 21',
    );
  }
});

it('two saved meals with the same link: the newest answer and the latest date speak for it', () => {
  const meals = [
    { id: 'old', source_url: 'https://example.test/tacos' },
    { id: 'new', source_url: 'https://example.test/tacos' },
  ];
  const dinners: Dinner[] = [
    { mealId: 'old', date: '2026-11-10' },
    { mealId: 'new', date: '2026-11-21' },
  ];
  const verdicts = [verdict('old', '2026-11-10', { a: 'down', b: 'up' }), verdict('new', '2026-11-21')];
  expect(madeLines(meals, verdicts, dinners, TODAY).get('https://example.test/tacos')).toBe(
    'You’ve made this. Everyone liked it · last had Nov 21',
  );
  // Either order of the rows gives the same answer.
  expect(madeLines([...meals].reverse(), verdicts, dinners, TODAY).get('https://example.test/tacos')).toBe(
    'You’ve made this. Everyone liked it · last had Nov 21',
  );
});

it('the Favorites row line: strong words, then the date, and "Made 1 time" for a skipped dinner', () => {
  expect(mealLine({ verdict: verdict('m1', '2026-11-22'), lastHad: '2026-11-22', timesPlanned: 1 })).toEqual({
    strong: 'Everyone liked it',
    rest: 'last had Nov 22',
  });
  expect(mealLine({ verdict: null, lastHad: '2026-11-22', timesPlanned: 1 })).toEqual({
    strong: 'Made 1 time',
    rest: 'last had Nov 22',
  });
  // With no history read (it failed), the row keeps what it said before this change.
  expect(mealLine({ verdict: null, lastHad: null, timesPlanned: 0 })).toEqual({ strong: 'Not made yet', rest: null });
  expect(mealLine({ verdict: null, lastHad: null, timesPlanned: 3 })).toEqual({ strong: 'Made 3 times', rest: null });
});
