import { describe, expect, it } from 'vitest';
import { cleanIdeas, nextAsks } from '@/lib/suggest/ideas';
import { suggestPrompt } from '@/lib/suggest/prompt';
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
  // Review I5 (Dec 19): the model's words never vouch for safety; the app's own allergy lines do that.
  it.each([
    'Safe for Maya’s peanut allergy',
    'Nut-free, so everyone can eat it',
    'No allergens here',
    'Gluten free and quick',
    'Dairy-free comfort food',
    'Fine for the egg allergy',
  ])('clears a why that makes a safety claim: %s', (why) => {
    expect(cleanIdeas([{ kind: 'new', title: 'Tacos', why }], new Set())).toEqual([{ kind: 'new', title: 'Tacos', why: '' }]);
    expect(cleanIdeas([{ kind: 'favorite', mealId: 'm1', why }], new Set(['m1']))).toEqual([{ kind: 'favorite', mealId: 'm1', why: '' }]);
  });
  it('keeps an ordinary why', () =>
    expect(cleanIdeas([neu('Tacos')].map((i) => ({ ...i, why: 'Quick, and the kids can build their own.' })), new Set())[0].why).toBe(
      'Quick, and the kids can build their own.',
    ));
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

describe('suggestPrompt', () => {
  it('tells the model the why line never mentions allergies or safety', () => {
    const { system } = suggestPrompt({ asks: ['quick'], people: [], favorites: [], planned: [] } as never);
    expect(system).toMatch(/never mention allergies, allergens or safety/i);
  });
});
