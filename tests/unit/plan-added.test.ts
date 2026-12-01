import { describe, expect, it } from 'vitest';
import { ADDED_KEY, ADDED_MS, clearAdded, markAdded, readAdded } from '@/lib/plan/added';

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

const note = {
  added: [{ id: 'n1', day: 'tue' as const, mealId: 'm1' }],
  skipped: ['wed' as const],
  alreadyPlanned: ['thu' as const],
  dropped: ['mon' as const],
};

describe('the Added note', () => {
  it('round-trips through storage, stamped with the time', () => {
    const s = memory();
    markAdded(note, s, 1000);
    expect(readAdded(s, 1500)).toEqual({ ...note, at: 1000 });
  });

  it('is still there when read twice within a minute', () => {
    const s = memory();
    markAdded(note, s, 1000);
    expect(readAdded(s, 2000)).not.toBeNull();
    expect(readAdded(s, 1000 + ADDED_MS - 1)).toEqual({ ...note, at: 1000 });
  });

  it('after a minute it is null and removed', () => {
    const s = memory();
    markAdded(note, s, 1000);
    expect(readAdded(s, 1000 + ADDED_MS)).toBeNull();
    expect(s.getItem(ADDED_KEY)).toBeNull();
  });

  it('clearAdded removes it', () => {
    const s = memory();
    markAdded(note, s, 1000);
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
    markAdded(note, s, 10 * ADDED_MS);
    expect(readAdded(s, 1)).toBeNull();
  });

  it('no storage, or storage that throws, never throws', () => {
    expect(() => markAdded(note, null, 1)).not.toThrow();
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
    expect(() => markAdded(note, broken, 1)).not.toThrow();
    expect(readAdded(broken, 1)).toBeNull();
    expect(() => clearAdded(broken)).not.toThrow();
  });
});
