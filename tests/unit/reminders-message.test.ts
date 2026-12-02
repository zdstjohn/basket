import { describe, expect, it } from 'vitest';
import { cardRows, eveningMessage, pushPayload, testMessage, timedMessage } from '@/lib/reminders/message';
import { chiliOn, dinnersWith, marinate, slow, soak, thaw } from './reminders-fixtures';

describe('messages', () => {
  it('writes the evening summary', () => {
    expect(eveningMessage('Slow-cooker three-bean chili', [soak, slow], '18:00')).toEqual({
      title: 'Tomorrow: Slow-cooker three-bean chili',
      body: 'Tonight: soak the dried beans. Tomorrow: start the slow cooker by 10:00 am.',
    });
    expect(eveningMessage('Chili', [soak, thaw], '18:00').body).toBe('Tonight: soak the dried beans and move the chicken thighs from the freezer to the fridge.');
    expect(eveningMessage('Chili', [slow], '14:30').body).toBe('Tomorrow: start the slow cooker by 6:30 am.');
  });

  it('lists three with commas, sorts tomorrow by time, and puts an untimed item tonight', () => {
    const other = { ...soak, id: 'other', text: 'Make the dough' };
    expect(eveningMessage('Chili', [soak, thaw, other], '18:00').body).toBe(
      'Tonight: soak the dried beans, move the chicken thighs from the freezer to the fridge and make the dough.',
    );
    expect(eveningMessage('Chili', [marinate, slow], '18:00').body).toBe('Tomorrow: start the slow cooker by 10:00 am and marinate the tofu by 2:00 pm.');
    // 12 h before an 11:00 dinner falls before midnight, so it has no time of its own: it goes tonight.
    expect(eveningMessage('Chili', [{ ...slow, hours: 12 }], '11:00').body).toBe('Tonight: start the slow cooker.');
  });

  it('writes the timed reminder and the test', () => {
    expect(timedMessage('Slow-cooker three-bean chili', slow, '18:00')).toEqual({
      title: 'Start the slow cooker by 10:00 am',
      body: 'For tonight’s Slow-cooker three-bean chili.',
    });
    expect(testMessage()).toEqual({ title: 'Reminders are on', body: 'Basket will tell you the evening before when a dinner needs a head start.' });
  });
});

describe('pushPayload', () => {
  it('builds a declarative payload and keeps it short', () => {
    const p = JSON.parse(pushPayload({ title: 'T'.repeat(200), body: 'word '.repeat(100), tag: 'k' }, 'https://basket.test'));
    expect(p.web_push).toBe(8030);
    expect(p.notification).toMatchObject({ navigate: 'https://basket.test/week', tag: 'k', silent: false });
    expect(p.notification.title.length).toBeLessThanOrEqual(80);
    expect(p.notification.body.length).toBeLessThanOrEqual(180);
  });

  it('payload keeps the task first and stays within the cut for long words', () => {
    const task = { ...slow, text: 'Start the ' + 'big '.repeat(16) + 'pot' }; // 77 characters, hand-typed
    const m = timedMessage('Crispy sesame tofu with broccolini and brown rice and a very long name indeed', task, '18:00');
    const p = JSON.parse(pushPayload({ ...m, tag: 't' }, 'https://basket.test')).notification;
    expect(p.title.startsWith('Start the big')).toBe(true);
    expect(p.title.length).toBeLessThanOrEqual(80);
    expect(p.body.length).toBeLessThanOrEqual(180);
  });

  it('cuts at a word with an ellipsis, and leaves a short message alone', () => {
    const p = JSON.parse(pushPayload({ title: 'a '.repeat(50).trim(), body: 'Fine.', tag: 'k' }, 'https://basket.test')).notification;
    expect(p.title.endsWith('a…')).toBe(true);
    expect(p.title.length).toBeLessThanOrEqual(80);
    expect(p.body).toBe('Fine.');
    expect(Object.keys(p).sort()).toEqual(['body', 'navigate', 'silent', 'tag', 'title']);
  });

  // Checks only that the code adds no person's details of its own; a dinner name or a hand-typed task is shown as the family typed it.
  it('adds no person’s details of its own to a message', () => {
    const all = [eveningMessage('Chili', [soak, slow, thaw], '18:00'), timedMessage('Chili', slow, '18:00'), testMessage()]
      .flatMap((m) => [m.title, m.body])
      .join(' ');
    for (const w of ['Mom', 'Dad', 'kid', 'allerg', 'year']) expect(all).not.toContain(w);
  });
});

describe('cardRows', () => {
  it('lists the card rows in order, with the words', () => {
    const rows = (min: number, done: string[] = []) =>
      cardRows(dinnersWith(done), { date: '2026-11-25', tomorrow: '2026-11-26', minutes: min }, '18:00').map((r) => [r.when, r.what, r.forMeal, r.soon]);
    expect(rows(600)).toEqual([
      ['Today by 2:00 pm', 'Marinate the tofu', 'For tonight’s Crispy sesame tofu', true],
      ['Tonight', 'Soak the dried beans', 'For Thursday’s Slow-cooker three-bean chili', true],
      ['Tomorrow by 10:00 am', 'Start the slow cooker', 'For Thursday’s Slow-cooker three-bean chili', false],
    ]);
    expect(rows(1090).map((r) => r[1])).toEqual(['Soak the dried beans', 'Start the slow cooker']);
    expect(rows(600, ['soak']).map((r) => r[1])).toEqual(['Marinate the tofu', 'Start the slow cooker']);
    expect(cardRows(dinnersWith([]), { date: '2026-11-25', tomorrow: '2026-11-26', minutes: 600 }, '18:00:00').length).toBe(3); // M7
  });

  it('puts plain "Today" first, keys rows by dinner and item, and ignores other days', () => {
    const today = chiliOn('2026-11-25', { weekMealId: 'wm-t' });
    const r = cardRows([today, chiliOn('2026-11-27', { weekMealId: 'wm-x' })], { date: '2026-11-25', tomorrow: '2026-11-26', minutes: 300 }, '18:00');
    expect(r.map((x) => [x.key, x.when])).toEqual([
      ['wm-t:soak', 'Today'],
      ['wm-t:slow', 'Today by 10:00 am'],
    ]);
    expect(r[0]).toMatchObject({ weekMealId: 'wm-t', itemId: 'soak', soon: true, forMeal: 'For tonight’s Slow-cooker three-bean chili' });
  });

  it('one meal planned twice keeps separate Done marks', () => {
    const twice = [chiliOn('2026-11-25', { weekMealId: 'wm-a', prepDone: ['slow'] }), chiliOn('2026-11-26', { weekMealId: 'wm-b', prepDone: [] })];
    const r = cardRows(twice, { date: '2026-11-25', tomorrow: '2026-11-26', minutes: 600 }, '18:00');
    expect(r.filter((x) => x.weekMealId === 'wm-a').map((x) => x.itemId)).toEqual(['soak']);
    expect(r.filter((x) => x.weekMealId === 'wm-b').map((x) => x.itemId)).toEqual(['soak', 'slow']);
  });
});
