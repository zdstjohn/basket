import { describe, expect, it } from 'vitest';
import { pasteCheck, splitPastedSteps } from '@/lib/cook/paste';

describe('splitPastedSteps', () => {
  it('drops blank lines and leading numbers and bullets', () => {
    expect(splitPastedSteps('1. Rinse the quinoa.\n\n2) Roast at 425°F.\n- Toast the almonds\n• Toss.\nStep 5: Serve.\n   ')).toEqual([
      'Rinse the quinoa.',
      'Roast at 425°F.',
      'Toast the almonds',
      'Toss.',
      'Serve.',
    ]);
  });
  it('gives none for nothing', () => {
    expect(splitPastedSteps('')).toEqual([]);
  });
});

describe('pasteCheck', () => {
  it('counts steps and timers', () => {
    const text = '1. Rinse the quinoa.\n2. Simmer for 15 minutes.\n3. Roast for 20 minutes, then 5 minutes more.\n4. Serve.';
    const r = pasteCheck(text);
    expect(r.steps).toHaveLength(4);
    expect(r.line).toBe('4 steps · 3 timers found');
    expect(r.ok).toBe(true);
    expect(r.warning).toBeNull();
  });
  it('says one step and one timer', () => {
    expect(pasteCheck('Simmer for 1 minute.').line).toBe('1 step · 1 timer found');
  });
  it('leaves out the timers when there are none', () => {
    expect(pasteCheck('Fluff.\nServe.').line).toBe('2 steps');
  });
  it('is not ok with nothing', () => {
    expect(pasteCheck('')).toEqual({ steps: [], line: '', warning: null, ok: false });
  });
  it('refuses a step over 1,000 characters', () => {
    const r = pasteCheck(`Fluff.\n${'a'.repeat(1001)}`);
    expect(r.warning).toBe('Step 2 is longer than 1,000 characters. Put a line break where the next step starts.');
    expect(r.ok).toBe(false);
  });
  it('keeps the first 60 steps', () => {
    const r = pasteCheck(Array.from({ length: 61 }, (_, i) => `Step number ${i}.`).join('\n'));
    expect(r.warning).toBe('Only the first 60 steps are kept.');
    expect(r.ok).toBe(true);
    expect(r.steps).toHaveLength(60);
  });
});
