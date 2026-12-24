import { describe, expect, it } from 'vitest';
import type { Night } from '@/lib/domain/plan';
import { ADDED_KEY, ADDED_MS, changedWeek, clearAdded, markAdded, mergeAdded, readAdded, saveNotice, stillToAdd } from '@/lib/plan/added';

function memory(): Storage {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, String(v)),
  };
}

const WEEK = '2026-12-20';
const note = {
  added: [{ id: 'n1', day: 'tue' as const, mealId: 'm1' }],
  skipped: ['wed' as const],
  alreadyPlanned: ['thu' as const],
  dropped: ['mon' as const],
};

describe('the Added note', () => {
  it('round-trips through storage, stamped with the time', () => {
    const s = memory();
    markAdded(note, WEEK, s, 1000);
    expect(readAdded(s, 1500)).toEqual({ ...note, weekStart: WEEK, at: 1000 });
  });

  it('is still there when read twice within a minute', () => {
    const s = memory();
    markAdded(note, WEEK, s, 1000);
    expect(readAdded(s, 2000)).not.toBeNull();
    expect(readAdded(s, 1000 + ADDED_MS - 1)).toEqual({ ...note, weekStart: WEEK, at: 1000 });
  });

  it('after a minute it is null and removed', () => {
    const s = memory();
    markAdded(note, WEEK, s, 1000);
    expect(readAdded(s, 1000 + ADDED_MS)).toBeNull();
    expect(s.getItem(ADDED_KEY)).toBeNull();
  });

  it('clearAdded removes it', () => {
    const s = memory();
    markAdded(note, WEEK, s, 1000);
    clearAdded(s);
    expect(s.getItem(ADDED_KEY)).toBeNull();
    expect(readAdded(s, 1001)).toBeNull();
  });

  it('a broken value is null and removed', () => {
    const s = memory();
    s.setItem(ADDED_KEY, '{"added":"nope"}');
    expect(readAdded(s, 1)).toBeNull();
    expect(s.getItem(ADDED_KEY)).toBeNull();
    s.setItem(ADDED_KEY, 'not json');
    expect(readAdded(s, 1)).toBeNull();
  });

  it('a note from the future (clock moved back) is not kept for ever', () => {
    const s = memory();
    markAdded(note, WEEK, s, 10 * ADDED_MS);
    expect(readAdded(s, 1)).toBeNull();
  });

  it('no storage, or storage that throws, never throws', () => {
    expect(() => markAdded(note, WEEK, null, 1)).not.toThrow();
    expect(readAdded(null, 1)).toBeNull();
    expect(() => clearAdded(null)).not.toThrow();
    const broken = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('full');
      },
      removeItem: () => {
        throw new Error('denied');
      },
    } as unknown as Storage;
    expect(() => markAdded(note, WEEK, broken, 1)).not.toThrow();
    expect(readAdded(broken, 1)).toBeNull();
    expect(() => clearAdded(broken)).not.toThrow();
  });
});

describe('a save that failed part way (I1)', () => {
  const first = {
    added: [{ id: 'n1', day: 'tue' as const, mealId: 'm1' }],
    skipped: ['thu' as const],
    alreadyPlanned: [],
    dropped: ['fri' as const],
  };
  const draft = (day: Night['day']): Night => ({ day, kind: 'draft', mealId: `m-${day}`, isNew: false, points: [], addsCents: null });

  it('the retry leaves out nights already on the week, and keeps the failed one and the rest', () => {
    const nights: Night[] = [draft('tue'), draft('wed'), draft('thu'), draft('fri'), { day: 'sat', kind: 'open', why: 'chosen' }];
    expect(stillToAdd(nights, first).map((n) => n.day)).toEqual(['wed', 'fri', 'sat']);
    expect(stillToAdd(nights, null)).toBe(nights);
  });

  it('the note after the retry carries both tries, so Undo takes off every dinner added', () => {
    const second = { added: [{ id: 'n2', day: 'wed' as const, mealId: 'm2' }], skipped: [], alreadyPlanned: ['sat' as const], dropped: [] };
    expect(mergeAdded(first, second)).toEqual({
      added: [first.added[0], second.added[0]],
      skipped: ['thu'],
      alreadyPlanned: ['sat'],
      dropped: ['fri'],
    });
    expect(mergeAdded(null, second)).toEqual(second);
  });

  it('a night left open on the first try and added on the retry is no longer said as left open', () => {
    const second = { added: [{ id: 'n3', day: 'fri' as const, mealId: 'm3' }], skipped: [], alreadyPlanned: [], dropped: [] };
    expect(mergeAdded(first, second).dropped).toEqual([]);
  });
});

describe('after a save that failed part way: what the screen says (R1, R2)', () => {
  const draft = (day: Night['day']): Night => ({ day, kind: 'draft', mealId: `m-${day}`, isNew: true, points: [], addsCents: null });
  const soFar = { added: [{ id: 'n1', day: 'tue' as const, mealId: 'm1' }], skipped: [], alreadyPlanned: [], dropped: [] };

  it('the added summary, and the failed night while it is still drafted', () => {
    const n = saveNotice({ error: true, failed: ['wed'], nights: [draft('wed')], soFar });
    expect(n.summary).toEqual({ strong: 'Added 1 dinner.', rest: null });
    expect(n.error).toBe('Wednesday didn’t save. Try again.');
  });

  it('the failed night left open (or gone): no error, so Use is never stuck under a stale banner', () => {
    const open: Night[] = [{ day: 'wed', kind: 'open', why: 'chosen' }];
    expect(saveNotice({ error: true, failed: ['wed'], nights: open, soFar }).error).toBeNull();
    expect(saveNotice({ error: true, failed: ['wed'], nights: [], soFar }).error).toBeNull();
    expect(saveNotice({ error: true, failed: ['wed'], nights: open, soFar }).summary).not.toBeNull();
  });

  it('only the failed nights still drafted are named', () => {
    const nights: Night[] = [draft('wed'), { day: 'fri', kind: 'open', why: 'chosen' }];
    expect(saveNotice({ error: true, failed: ['wed', 'fri'], nights, soFar }).error).toBe('Wednesday didn’t save. Try again.');
  });

  it('nothing added: the plain line; any other failure: the plain line; no error: nothing', () => {
    expect(saveNotice({ error: true, failed: ['wed'], nights: [draft('wed')], soFar: null })).toEqual({ summary: null, error: 'That didn’t save. Try again.' });
    expect(saveNotice({ error: true, failed: [], nights: [draft('wed')], soFar: null }).error).toBe('That didn’t save. Try again.');
    expect(saveNotice({ error: false, failed: [], nights: [draft('wed')], soFar: null })).toEqual({ summary: null, error: null });
  });

  it('a plain failure with no drafted night left (the week came back full, say after a lost answer): no stale error', () => {
    const planned: Night[] = [{ day: 'wed', kind: 'open', why: 'chosen' }];
    expect(saveNotice({ error: true, failed: [], nights: [], soFar: null })).toEqual({ summary: null, error: null });
    expect(saveNotice({ error: true, failed: [], nights: planned, soFar: null }).error).toBeNull();
    expect(saveNotice({ error: true, failed: [], nights: [], soFar }).summary).toEqual({ strong: 'Added 1 dinner.', rest: null });
    expect(saveNotice({ error: true, failed: [], nights: [], soFar }).error).toBeNull();
    // While a drafted night is still there to add, the failure is said.
    expect(saveNotice({ error: true, failed: [], nights: [draft('fri')], soFar }).error).toBe('That didn’t save. Try again.');
  });

  it('the week is reloaded when any night was added, skipped or already planned', () => {
    const none = { added: [], skipped: [], alreadyPlanned: [], dropped: ['mon' as const] };
    expect(changedWeek(none)).toBe(false);
    expect(changedWeek({ ...none, added: soFar.added })).toBe(true);
    expect(changedWeek({ ...none, skipped: ['thu'] })).toBe(true);
    expect(changedWeek({ ...none, alreadyPlanned: ['thu'] })).toBe(true);
  });
});
