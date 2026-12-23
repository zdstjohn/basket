import { describe, expect, it } from 'vitest';
import type { Point } from '@/lib/domain/plan';
import type { Person } from '@/lib/domain/types';
import type { Verdict } from '@/lib/domain/verdicts';
import {
  PLAN_COPY, addedLine, addsLine, budgetSwapLine, entryLine, exhaustedLine, foodsLine, meterNote, openWhy, reasonLine,
  notSavedLine, saleWords, toAddLine, undoFailedLine, undoneLine, whyLists, type WordsCtx,
} from '@/lib/domain/plan-words';

const person = (id: string, name: string, age = 30): Person => ({ id, name, age, diet: 'none', appetite: 1, dislikes: [] });
const mom = person('m', 'Mom');
const son = person('s', 'Son', 6);
const dau4 = person('d4', 'Daughter', 4);
const dau7 = person('d7', 'Daughter', 7);
const dad = person('f', 'Dad');
const people = [mom, son, dau4, dau7, dad];

const verdict = (votes: Verdict['votes']): Verdict => ({ mealId: 'x', eatenOn: '2026-11-11', status: 'answered', votes });
const ctx = (o: Partial<WordsCtx> = {}): WordsCtx => ({
  day: 'wed', people, verdict: null, lastHad: null, minutes: null, loved: null, drafted: 4, priciest: false, ...o,
});
const pt = (key: Point['key'], o: Partial<Point> = {}): Point => ({ key, points: 0, ...o });

const everything: string[] = [];
const seen = (...s: (string | null)[]): void => { everything.push(...s.filter((x): x is string => x !== null)); };

describe('reasonLine', () => {
  it.each<[string, Point[], Partial<WordsCtx>, string]>([
    ['no swap, one person', [pt('no_swap', { people: ['m'] })], {}, 'Mom has no swap saved'],
    ['no swap, two people', [pt('no_swap', { people: ['m', 's'] })], {}, 'Mom and Son have no swap saved'],
    ['new says how loved it is', [pt('new'), pt('regular'), pt('favorite')], { loved: '★ 4.7 from 812 ratings' }, '★ 4.7 from 812 ratings · A regular'],
    ['new with nothing else to say', [pt('new')], {}, 'New to you'],
    ['quick minutes: the row has them already', [pt('quick', { quick: 'minutes' })], { minutes: 25 }, 'A favorite'],
    ['quick slow cooker', [pt('quick', { quick: 'slow_cooker' })], {}, 'Slow cooker'],
    ['quick make ahead', [pt('quick', { quick: 'make_ahead' })], {}, 'Made ahead'],
    ['quick no cook', [pt('quick', { quick: 'no_cook' })], {}, 'No cooking'],
    ['regular', [pt('regular')], {}, 'A regular'],
    ['verdict drops the didn’t try tail', [pt('all_liked'), pt('regular')], { verdict: verdict({ m: 'up', s: 'up', d4: 'skip' }) }, 'A regular · Everyone liked it'],
    ['most liked', [pt('most_liked')], { verdict: verdict({ m: 'up', s: 'up', d4: 'down' }) }, '2 of 3 liked it'],
    ['shares, several foods', [pt('shares', { foods: ['peppers', 'celery'], day: 'sun' })], {}, 'Uses Sunday’s peppers and celery'],
    ['shares, one food', [pt('shares', { foods: ['cilantro'], day: 'sun' })], {}, 'Uses Sunday’s cilantro'],
    ['rested', [pt('rested', { lastHad: '2026-11-08' })], {}, 'Not had since Nov 8'],
    // M7: "never had" only means no dinner date is on record, so it is never said; the line falls back.
    ['rested, never had', [pt('rested', { lastHad: null })], {}, 'A favorite'],
    ['favorite', [pt('favorite')], {}, 'A favorite'],
    ['fallback', [], {}, 'A favorite'],
    ['only the first two', [pt('rested', { lastHad: '2026-11-08' }), pt('favorite'), pt('regular'), pt('shares', { foods: ['rice'], day: 'mon' })], {}, 'A regular · Uses Monday’s rice'],
    ['no swap comes first', [pt('regular'), pt('no_swap', { people: ['m'] }), pt('quick', { quick: 'slow_cooker' })], {}, 'Mom has no swap saved · Slow cooker'],
    ['a new recipe never says it was not made yet', [pt('new'), pt('rested', { lastHad: null })], {}, 'New to you'],
    ['uses up, one food', [pt('use_up', { points: 8, foods: ['zucchini'] })], {}, 'Uses your zucchini'],
    ['uses up names two foods at most', [pt('use_up', { points: 16, foods: ['zucchini', 'brie', 'kale'] })], {}, 'Uses your zucchini and brie'],
    ['uses up comes before quick and a regular', [pt('regular'), pt('use_up', { foods: ['zucchini'] }), pt('quick', { quick: 'slow_cooker' })], {}, 'Uses your zucchini · Slow cooker'],
    ['uses up comes before a regular', [pt('regular'), pt('use_up', { foods: ['zucchini'] })], {}, 'Uses your zucchini · A regular'],
    ['uses up says neither shares nor favorite after it', [pt('use_up', { foods: ['feta'] }), pt('shares', { foods: ['rice'], day: 'mon' }), pt('favorite')], {}, 'Uses your feta'],
    ['no swap still comes first', [pt('use_up', { foods: ['zucchini'] }), pt('no_swap', { people: ['m'] })], {}, 'Mom has no swap saved · Uses your zucchini'],
    ['a new recipe says what it uses first', [pt('new'), pt('use_up', { foods: ['zucchini'] })], { loved: '★ 4.7' }, 'Uses your zucchini · ★ 4.7'],
  ])('%s', (_n, points, o, want) => {
    const got = reasonLine(points, ctx(o));
    expect(got).toBe(want);
    expect(got.split(' · ').length).toBeLessThanOrEqual(3);
    seen(got);
  });

  it('starts with what it uses up, ahead of the verdict', () => {
    const got = reasonLine(
      [pt('use_up', { points: 16, foods: ['zucchini', 'brie', 'kale'] }), pt('all_liked', { points: 30 })],
      ctx({ verdict: verdict({ m: 'up', s: 'up' }) }),
    );
    expect(got.startsWith('Uses your zucchini and brie')).toBe(true);
    expect(got).toBe('Uses your zucchini and brie · Everyone liked it');
    seen(got);
  });

  it('is never longer than two parts and never has a didn’t try tail', () => {
    const got = reasonLine(
      [pt('no_swap', { people: ['m'] }), pt('regular'), pt('all_liked'), pt('favorite')],
      ctx({ verdict: verdict({ m: 'up', d4: 'skip' }) }),
    );
    expect(got).toBe('Mom has no swap saved · A regular');
    expect(got).not.toMatch(/didn’t try/);
  });
});

describe('whyLists', () => {
  it.each<[string, Point[], Partial<WordsCtx>, string[], string[]]>([
    ['uses up comes first', [pt('regular'), pt('use_up', { points: 16, foods: ['zucchini', 'brie', 'kale'] })], {}, ['Uses the zucchini, brie and kale you have', 'A regular in your house'], []],
    ['uses up, one food', [pt('use_up', { points: 8, foods: ['zucchini'] })], {}, ['Uses the zucchini you have'], []],
    ['regular', [pt('regular')], {}, ['A regular in your house'], []],
    ['verdict and last had', [pt('all_liked')], { verdict: verdict({ m: 'up', s: 'up' }), lastHad: '2026-11-11' }, ['Everyone liked it · last had Nov 11'], []],
    ['verdict alone', [pt('most_liked')], { verdict: verdict({ m: 'up', s: 'up', d4: 'down' }) }, ['2 of 3 liked it'], []],
    ['favorite', [pt('favorite')], {}, ['A favorite nobody has answered about yet'], []],
    ['shares', [pt('shares', { foods: ['pepper', 'celery'], day: 'sun' })], {}, ['Uses the pepper and celery you’re buying for Sunday'], []],
    ['quick minutes', [pt('quick', { quick: 'minutes' })], { minutes: 25 }, ['Quick enough for the night: 25 min'], []],
    ['quick slow cooker', [pt('quick', { quick: 'slow_cooker' })], {}, ['Quick enough for the night: slow cooker'], []],
    ['quick made ahead', [pt('quick', { quick: 'make_ahead' })], {}, ['Quick enough for the night: made ahead'], []],
    ['quick no cook', [pt('quick', { quick: 'no_cook' })], {}, ['Quick enough for the night: no cooking'], []],
    ['new with loved', [pt('new')], { loved: '♥ 2,340 likes' }, ['New to you · ♥ 2,340 likes'], []],
    ['new alone', [pt('new')], {}, ['New to you'], []],
    ['rested', [pt('rested', { lastHad: '2026-11-08' })], {}, ['Not had since Nov 8'], []],
    ['rested, a new recipe says nothing about never', [pt('new'), pt('rested', { lastHad: null })], {}, ['New to you'], []],
    ['M7: rested with no dinner on record says nothing about never', [pt('rested', { lastHad: null })], {}, [], []],
    ['cost', [pt('cost', { cents: 1900, points: -6 })], { drafted: 1 }, [], ['Adds about $19']],
    ['cost, the most of the four', [pt('cost', { cents: 1900, points: -6 })], { priciest: true, drafted: 4 }, [], ['Adds about $19, the most of the four']],
    ['cost, the most of the two', [pt('cost', { cents: 1900, points: -6 })], { priciest: true, drafted: 2 }, [], ['Adds about $19, the most of the two']],
    ['cost, the most of the seven', [pt('cost', { cents: 1900, points: -6 })], { priciest: true, drafted: 7 }, [], ['Adds about $19, the most of the seven']],
    ['cost, priciest of one is not said', [pt('cost', { cents: 1900, points: -6 })], { priciest: true, drafted: 1 }, [], ['Adds about $19']],
    ['over budget', [pt('over_budget')], {}, [], ['Takes the week past your budget']],
    ['over wiggle room', [pt('over_cushion')], {}, [], ['Takes the week past your wiggle room']],
    ['won’t eat', [pt('wont_eat', { people: ['d4'], foods: ['sausage'] })], {}, [], ['Daughter (4) won’t eat the sausage, and no swap is saved']],
    ['a third won’t-eat person is still named', [
      pt('wont_eat', { people: ['m'], foods: ['sausage'], points: -8 }),
      pt('wont_eat', { people: ['s'], foods: ['sausage'], points: -8 }),
      pt('wont_eat', { people: ['f'], foods: ['sausage'], points: 0 }),
    ], {}, [], [
      'Mom won’t eat the sausage, and no swap is saved',
      'Son won’t eat the sausage, and no swap is saved',
      'Dad won’t eat the sausage, and no swap is saved',
    ]],
    ['no swap', [pt('no_swap', { people: ['m'] })], {}, [], ['Mom has no swap saved for this one']],
    ['no swap, two', [pt('no_swap', { people: ['m', 's'] })], {}, [], ['Mom and Son have no swap saved for this one']],
    ['same protein before', [pt('same_protein', { protein: 'chicken', side: 'before' })], {}, [], ['Chicken again, like the night before']],
    ['same protein after', [pt('same_protein', { protein: 'chicken', side: 'after' })], {}, [], ['Chicken again, like the night after']],
    ['same cuisine', [pt('same_cuisine', { cuisine: 'mexican', side: 'before' })], {}, [], ['Mexican again, like the night before']],
  ])('%s', (_n, points, o, forIt, against) => {
    const got = whyLists(points, ctx(o));
    expect(got).toEqual({ forIt, against });
    seen(...got.forIt, ...got.against);
  });
});

describe('openWhy', () => {
  it.each([
    ['none_quick', 'Nothing quick enough in your favorites.'],
    ['none_left', 'Nothing else fits without repeating.'],
    ['chosen', 'You left this night open.'],
  ] as const)('%s', (why, want) => {
    expect(openWhy(why)).toBe(want);
    seen(openWhy(why));
  });
});

describe('short lines', () => {
  it.each([
    ['exhaustedLine', exhaustedLine('thu'), 'That’s everything that fits Thursday.'],
    ['addsLine rounds', addsLine(1349), 'Adds about $13'],
    ['addsLine rounds up', addsLine(1350), 'Adds about $14'],
    ['addsLine null', addsLine(null), 'Not priced yet'],
    ['entryLine plural', entryLine(4), 'Fills the 4 open nights. Nothing is saved until you say so.'],
    ['entryLine singular', entryLine(1), 'Fills the 1 open night. Nothing is saved until you say so.'],
    ['toAddLine plural', toAddLine(4), 'Adds 4 dinners. You can change any of them after.'],
    ['toAddLine singular', toAddLine(1), 'Adds 1 dinner. You can change it after.'],
    ['toAddLine none', toAddLine(0), 'Nothing to add yet.'],
    ['notSavedLine one', notSavedLine(['wed']), 'Wednesday didn’t save. Try again.'],
    ['notSavedLine two', notSavedLine(['wed', 'fri']), 'Wednesday and Friday didn’t save. Try again.'],
    ['notSavedLine none', notSavedLine([]), 'That didn’t save. Try again.'],
    ['budgetSwapLine none', budgetSwapLine([]), null],
    ['budgetSwapLine one', budgetSwapLine(['wed']), 'Swapped Wednesday for a cheaper dinner to stay on budget.'],
    ['budgetSwapLine two', budgetSwapLine(['wed', 'fri']), 'Swapped Wednesday and Friday for cheaper dinners to stay on budget.'],
    ['budgetSwapLine three', budgetSwapLine(['mon', 'wed', 'fri']), 'Swapped Monday, Wednesday and Friday for cheaper dinners to stay on budget.'],
    ['undoneLine none', undoneLine([]), null],
    ['undoneLine one', undoneLine(['wed']), 'Wednesday changed since, so we left it.'],
    ['undoneLine two', undoneLine(['wed', 'fri']), 'Wednesday and Friday changed since, so we left them.'],
  ])('%s', (_n, got, want) => {
    expect(got).toBe(want);
    seen(got);
  });

  it('never says nothing cheaper exists', () => {
    expect(addsLine(1900)).not.toMatch(/cheapest|nothing cheaper|no cheaper/i);
  });
});

describe('meterNote', () => {
  const base = { drafted: 4, exact: true, pricing: false, unpriced: 0, storeName: 'Fred Meyer' };
  it.each<[string, Parameters<typeof meterNote>[0], string[]]>([
    ['product mode', base, ['With these 4 dinners. Fred Meyer prices today, whole packages.']],
    ['product mode, one', { ...base, drafted: 1 }, ['With this 1 dinner. Fred Meyer prices today, whole packages.']],
    ['no store', { ...base, exact: false }, ['With these 4 dinners.']],
    ['no store, one', { ...base, exact: false, drafted: 1 }, ['With this 1 dinner.']],
    ['nothing drafted', { ...base, drafted: 0 }, []],
    ['pricing', { ...base, pricing: true, unpriced: 3 }, ['With these 4 dinners. Fred Meyer prices today, whole packages.', 'Getting Fred Meyer prices…']],
    ['unpriced', { ...base, unpriced: 3 }, ['With these 4 dinners. Fred Meyer prices today, whole packages.', '3 foods aren’t priced yet, so this is a little low.']],
    ['one unpriced', { ...base, unpriced: 1 }, ['With these 4 dinners. Fred Meyer prices today, whole packages.', '1 food isn’t priced yet, so this is a little low.']],
    ['QFC household', { ...base, storeName: 'QFC', pricing: true }, ['With these 4 dinners. QFC prices today, whole packages.', 'Getting QFC prices…']],
  ])('%s', (_n, input, want) => {
    const got = meterNote(input);
    expect(got).toEqual(want);
    seen(...got);
  });
});

describe('addedLine', () => {
  const none = { added: [], skipped: [], dropped: [], alreadyPlanned: [] };
  it.each<[string, Parameters<typeof addedLine>[0], { strong: string; rest: string | null }]>([
    ['four', { ...none, added: ['mon', 'tue', 'wed', 'thu'] }, { strong: 'Added 4 dinners.', rest: null }],
    ['one', { ...none, added: ['mon'] }, { strong: 'Added 1 dinner.', rest: null }],
    ['skipped one', { ...none, added: ['mon'], skipped: ['wed'] }, { strong: 'Added 1 dinner.', rest: 'Wednesday already had one, so we left it.' }],
    ['skipped two', { ...none, added: ['mon'], skipped: ['wed', 'fri'] }, { strong: 'Added 1 dinner.', rest: 'Wednesday and Friday already had one, so we left them.' }],
    ['dropped one', { ...none, added: ['mon'], dropped: ['thu'] }, { strong: 'Added 1 dinner.', rest: 'Thursday was left open.' }],
    ['dropped two', { ...none, added: ['mon'], dropped: ['thu', 'fri'] }, { strong: 'Added 1 dinner.', rest: 'Thursday and Friday were left open.' }],
    ['skipped and dropped', { ...none, added: ['mon'], skipped: ['wed'], dropped: ['thu'] }, {
      strong: 'Added 1 dinner.', rest: 'Wednesday already had one, so we left it. Thursday was left open.',
    }],
    ['same dinner already there, one', { ...none, added: ['mon'], alreadyPlanned: ['wed'] }, { strong: 'Added 1 dinner.', rest: 'Wednesday already had this dinner, so we left it.' }],
    ['same dinner already there, two', { ...none, added: ['mon'], alreadyPlanned: ['wed', 'fri'] }, { strong: 'Added 1 dinner.', rest: 'Wednesday and Friday already had these dinners, so we left them.' }],
    ['everything together', { added: ['mon'], skipped: ['tue'], alreadyPlanned: ['wed'], dropped: ['thu'] }, {
      strong: 'Added 1 dinner.', rest: 'Tuesday already had one, so we left it. Wednesday already had this dinner, so we left it. Thursday was left open.',
    }],
    ['nothing added but a night was already planned', { ...none, alreadyPlanned: ['wed'] }, { strong: 'Nothing was added.', rest: 'Wednesday already had this dinner, so we left it.' }],
    ['nothing added', { ...none, skipped: ['wed'] }, { strong: 'Nothing was added.', rest: 'Wednesday already had one, so we left it.' }],
    ['nothing at all', none, { strong: 'Nothing was added.', rest: 'Every night already had a dinner.' }],
  ])('%s', (_n, input, want) => {
    const got = addedLine(input);
    expect(got).toEqual(want);
    seen(got.strong, got.rest);
  });
});

describe('undoFailedLine', () => {
  it.each<[string, { removed: ('mon' | 'wed' | 'fri')[]; failed: ('mon' | 'wed' | 'fri')[] }, string]>([
    ['some removed, one failed', { removed: ['mon', 'wed'], failed: ['fri'] }, 'Took out Monday and Wednesday. Friday may still be planned. Try Undo again.'],
    ['some removed, two failed', { removed: ['mon'], failed: ['wed', 'fri'] }, 'Took out Monday. Wednesday and Friday may still be planned. Try Undo again.'],
    ['none removed', { removed: [], failed: ['wed'] }, 'Nothing was taken out. Wednesday may still be planned. Try Undo again.'],
    ['nothing failed', { removed: ['mon'], failed: [] }, 'Took out Monday.'],
    ['nothing at all', { removed: [], failed: [] }, 'We couldn’t undo that. Try again.'],
  ])('%s', (_n, input, want) => {
    const got = undoFailedLine(input);
    expect(got).toBe(want);
    seen(got);
  });
});

describe('foodsLine', () => {
  it.each<[string[], string[], string | null]>([
    [[], [], null],
    [['feta'], [], 'Uses the feta you have.'],
    [['feta', 'eggs'], [], 'Uses both foods you have.'],
    [['feta', 'eggs', 'kale'], [], 'Uses all 3 foods you have.'],
    [['feta', 'eggs'], ['tofu'], 'Uses 2 of the 3 foods you have. Not used: tofu.'],
    [['feta'], ['tofu', 'kale', 'rice', 'eggs'], 'Uses 1 of the 5 foods you have. Not used: tofu, kale and 2 more.'],
    [[], ['tofu', 'kale'], 'Nothing here uses your tofu and kale.'],
  ])('used %j, left %j', (used, left, want) => {
    const got = foodsLine({ used, left });
    expect(got).toBe(want);
    seen(got);
  });
});

describe('PLAN_COPY', () => {
  it('holds every sentence exactly', () => {
    expect(PLAN_COPY).toEqual({
      draftTitle: 'Your week',
      notSavedYet: 'Nothing is saved until you say so.',
      restored: 'Picked earlier today.',
      changeAnswers: 'Change answers',
      noNew: 'No new recipe this time. These are all from your own list.',
      finding: 'Finding something new…',
      nothingHead: 'Nothing to plan from yet.',
      nothingBody: 'Plan my week picks from your favorites. Add a few dinners you like and it will have something to work with.',
      findDinner: 'Find a dinner',
      offlineUse: 'You’re offline. Your draft will keep until you’re back.',
      offlineOpen: 'You’re offline. Plan my week needs a connection.',
      loadFailed: 'Couldn’t load this week.',
      saveFailed: 'That didn’t save. Try again.',
      nothingToAdd: 'Nothing to add yet.',
      undoFailed: 'We couldn’t undo that. Try again.',
      draftTag: 'Draft',
      alreadyPlanned: 'Already planned',
      nothingToBuy: 'nothing to buy',
      leftOpen: 'Left open',
      swapTail: ' It goes on the list too.',
      nothingPlanned: 'Nothing planned',
    });
    seen(...Object.values(PLAN_COPY));
  });
});

describe('wording rules', () => {
  it('has produced output to check', () => {
    expect(everything.length).toBeGreaterThan(80);
  });
  it('never says safe, nut-free, allergen or free of', () => {
    expect(everything.filter((s) => /\bsafe\b|nut-free|allergen|free of/i.test(s))).toEqual([]);
  });
  it('never shows points or wins, and never says not had yet', () => {
    expect(everything.filter((s) => /\bpoints?\b|\bscore|\bwins?\b|not had yet/i.test(s))).toEqual([]);
  });
  it('never says nothing cheaper exists', () => {
    expect(everything.filter((s) => /nothing cheaper|no cheaper|cheapest/i.test(s))).toEqual([]);
  });
});

describe('what’s on sale', () => {
  it('saleWords: is for one singular food, are for a plural food or two; the first two foods, capitalised', () => {
    expect(saleWords(['chicken thighs'])).toBe('Chicken thighs are on sale');
    expect(saleWords(['milk'])).toBe('Milk is on sale');
    expect(saleWords(['rice'])).toBe('Rice is on sale');
    expect(saleWords(['chicken thighs', 'bell peppers', 'milk'])).toBe('Chicken thighs and bell peppers are on sale');
    expect(saleWords(['milk', 'rice'])).toBe('Milk and rice are on sale');
  });

  it('reasonLine puts it after A regular, before the verdict', () => {
    const got = reasonLine(
      [pt('all_liked', { points: 30 }), pt('sale', { points: 4, foods: ['chicken thighs'] }), pt('regular', { points: 6 })],
      ctx({ verdict: verdict({ m: 'up', s: 'up' }) }),
    );
    expect(got).toBe('A regular · Chicken thighs are on sale');
    seen(got);
  });

  it('whyLists says it this week, after the use-up line', () => {
    const { forIt } = whyLists(
      [pt('regular'), pt('sale', { points: 4, foods: ['chicken thighs'] }), pt('use_up', { points: 8, foods: ['zucchini'] })],
      ctx(),
    );
    expect(forIt).toContain('Chicken thighs are on sale this week');
    expect(forIt.slice(0, 3)).toEqual(['Uses the zucchini you have', 'Chicken thighs are on sale this week', 'A regular in your house']);
    seen(...forIt);
  });
});
