import { describe, expect, it } from 'vitest';
import { cleanIdeas, nextAsks } from '@/lib/suggest/ideas';
import { SuggestAnswerSchema, SuggestBodySchema } from '@/lib/ai/schemas';

describe('nextAsks', () => {
  it('adds, trims and cuts at 500', () => {
    expect(nextAsks([], '  tacos ')).toEqual(['tacos']);
    expect(nextAsks(['a'], 'x'.repeat(600))[1]).toHaveLength(500);
  });
  it('ignores a blank ask', () => expect(nextAsks(['a'], '   ')).toEqual(['a']));
  it('starts fresh on the 6th ask', () => expect(nextAsks(['1', '2', '3', '4', '5'], 'six')).toEqual(['six']));
});

describe('cleanIdeas', () => {
  const fav = (mealId: string) => ({ kind: 'favorite' as const, mealId, why: 'w' });
  const neu = (title: string) => ({ kind: 'new' as const, title, why: 'w' });
  it('drops favorites that are not the household’s', () =>
    expect(cleanIdeas([fav('m1'), fav('evil')], new Set(['m1']))).toEqual([fav('m1')]));
  it('drops duplicates', () =>
    expect(cleanIdeas([fav('m1'), fav('m1'), neu('Fajitas'), neu(' fajitas ')], new Set(['m1']))).toEqual([
      fav('m1'),
      neu('Fajitas'),
    ]));
  it('drops a blank new title', () => expect(cleanIdeas([neu('   ')], new Set())).toEqual([]));
  it('caps at 5', () => expect(cleanIdeas(['a', 'b', 'c', 'd', 'e', 'f'].map(neu), new Set())).toHaveLength(5));
});

describe('SuggestBodySchema', () => {
  it('takes 1 to 5 asks of at most 500 characters', () => {
    expect(SuggestBodySchema.safeParse({ asks: ['tacos'] }).success).toBe(true);
    expect(SuggestBodySchema.safeParse({ asks: [] }).success).toBe(false);
    expect(SuggestBodySchema.safeParse({ asks: Array(6).fill('a') }).success).toBe(false);
    expect(SuggestBodySchema.safeParse({ asks: ['x'.repeat(501)] }).success).toBe(false);
    expect(SuggestBodySchema.safeParse({ asks: ['   '] }).success).toBe(false);
  });
});

describe('SuggestAnswerSchema', () => {
  it('reads favorite and new ideas, up to 8', () => {
    const ok = SuggestAnswerSchema.safeParse({
      ideas: [
        { kind: 'favorite', mealId: 'm1', why: 'Quick.' },
        { kind: 'new', title: 'Fajitas', why: 'Kids build their own.' },
      ],
    });
    expect(ok.success).toBe(true);
    expect(SuggestAnswerSchema.safeParse({ ideas: Array(9).fill({ kind: 'new', title: 't', why: 'w' }) }).success).toBe(false);
    expect(SuggestAnswerSchema.safeParse({ ideas: [{ kind: 'new', title: '', why: 'w' }] }).success).toBe(false);
  });
});
