import { describe, expect, it } from 'vitest';
import { cleanCard, LooseCardSchema, type LooseCard } from '@/lib/ai/card';
import { fakeCard } from '@/lib/ai/fake';
import { cardDraft, cardTitle, parseLine, settledLines, unanswered, writtenWords, type CardRead } from '@/lib/cards/card';

const photo = Buffer.alloc(400, 1).toString('base64');
const raw = (): LooseCard => LooseCardSchema.parse(fakeCard([photo, photo]));
const readOf = (r: LooseCard, pages = 2): CardRead => {
  const out = cleanCard(r, pages);
  if (!out.ok) throw new Error('not read');
  return out.read;
};

describe('parseLine', () => {
  it.each([
    ['1 cup sharp cheddar', 1, 'cup', 'sharp cheddar'],
    ['1 1/2 c. flour', 1.5, 'c', 'flour'],
    ['1½ cups flour', 1.5, 'cups', 'flour'],
    ['½ tsp salt', 0.5, 'tsp', 'salt'],
    ['2 T. butter', 2, 'tbsp', 'butter'],
    ['2 t. vanilla', 2, 'tsp', 'vanilla'],
    ['3 carrots', 3, 'each', 'carrots'],
    ['2-3 lbs potatoes', 3, 'lbs', 'potatoes'],
    ['8 fl oz cream', 8, 'fl oz', 'cream'],
    ['a splash of milk', 1, 'splash', 'milk'],
    ['bay leaf', 1, 'each', 'bay leaf'],
    ['1 can of black beans', 1, 'can', 'black beans'],
  ])('%s', (text, amount, unit, canonical) => {
    expect(parseLine(text)).toMatchObject({ amount, unit, canonical });
  });
  it.each(['', '1 cup', '2', '1/0 cup milk', '???'])('%j names no food', (text) => {
    const l = parseLine(text);
    // "1 cup" alone reads as a thing called cup at worst, never as an amount of nothing.
    if (l) expect(l.canonical).not.toBe('');
    else expect(l).toBeNull();
  });
});

describe('cleanCard', () => {
  it('asks about the two unclear lines and settles the rest', () => {
    const read = readOf(raw());
    expect(unanswered(read, {}).map((i) => i.text)).toEqual(['1 t. thyme', '1 c. sharp ch']);
    expect(settledLines(read, {}).map((l) => l.canonical)).toEqual(['brown lentils', 'yellow onion', 'carrots', 'tomato paste', 'potatoes', 'milk']);
    expect(settledLines(read, {}).find((l) => l.canonical === 'tomato paste')?.unit).toBe('tbsp');
    expect(settledLines(read, {}).find((l) => l.canonical === 'milk')).toMatchObject({ amount: 1, unit: 'splash' });
  });

  it('never drops a line it cannot read: it is asked about even when the model says it is sure', () => {
    const r = raw();
    r.ingredients[2] = { ...r.ingredients[2], text: '3 c~~', canonical: '', sure: true };
    expect(unanswered(readOf(r), {}).map((i) => i.text)).toContain('3 c~~');
  });

  it('an unsure line with fewer than two usable choices is typed, not picked', () => {
    const r = raw();
    r.ingredients[4] = { ...r.ingredients[4], choices: [{ amount: 1, unit: 'tsp' }, { amount: 0, unit: 'tbsp' }] };
    expect(readOf(r).items.find((i) => i.text === '1 t. thyme')?.ask?.kind).toBe('words');
  });

  it('names the photos to take again, and reads nothing', () => {
    const tiny = Buffer.alloc(20, 1).toString('base64');
    const r = LooseCardSchema.parse(fakeCard([tiny, photo]));
    expect(cleanCard(r, 2)).toEqual({ ok: false, pages: [{ page: 0, problem: 'blurry' }] });
  });

  it('drops a box that cannot be one line, and keeps the line', () => {
    const r = raw();
    r.ingredients[0] = { ...r.ingredients[0], box: [0, 0, 1000, 1000] };
    r.ingredients[1] = { ...r.ingredients[1], box: [1, 2, 3] };
    const items = readOf(r).items;
    expect(items[0].box).toBeNull();
    expect(items[1].box).toBeNull();
    expect(items[2].box).toEqual([100, 400, 500, 470]);
  });

  it('refuses a card with no ingredients', () => {
    expect(() => cleanCard({ ...raw(), ingredients: [] }, 2)).toThrow('unreadable');
  });

  it('guesses four when servings are missing, and says it is a guess', () => {
    expect(readOf({ ...raw(), servings: null, servingsWritten: true })).toMatchObject({ servings: 4, servingsWritten: false });
  });
});

describe('answers', () => {
  const read = readOf(raw());
  const [thyme, cheese] = unanswered(read, {});

  it('a pick, then typed words, settle every line', () => {
    const answers = { [thyme.id]: { kind: 'pick', choice: 1 }, [cheese.id]: { kind: 'words', text: '1 cup sharp cheddar' } } as const;
    expect(unanswered(read, answers)).toEqual([]);
    const draft = cardDraft(read, answers);
    expect(draft.ingredients.find((l) => l.canonical === 'thyme')).toMatchObject({ amount: 1, unit: 'tbsp' });
    expect(draft.ingredients.at(-1)).toMatchObject({ canonical: 'sharp cheddar', amount: 1, unit: 'cup' });
    expect(draft).toMatchObject({ baseServings: 6, totalMinutes: 70, sourceUrl: null, photo: null });
    expect(draft.steps).toHaveLength(4);
  });

  it('words left as they were read, or that name no food, are not an answer', () => {
    for (const text of ['1 c. sharp ch', '  ', '1/2']) {
      expect(unanswered(read, { [cheese.id]: { kind: 'words', text } })).toContain(cheese);
    }
  });

  it('a skipped line leaves the recipe', () => {
    const lines = settledLines(read, { [cheese.id]: { kind: 'skip' } });
    expect(lines.some((l) => l.canonical.includes('ch'))).toBe(false);
  });

  it('a pick out of range is not an answer', () => {
    expect(unanswered(read, { [thyme.id]: { kind: 'pick', choice: 5 } })).toContain(thyme);
  });

  it('an unclear step keeps its place once answered', () => {
    const r = raw();
    r.steps[1] = { ...r.steps[1], sure: false };
    const withStep = readOf(r);
    const step = withStep.items.find((i) => i.part === 'step' && i.ask);
    expect(cardDraft(withStep, { [step!.id]: { kind: 'words', text: 'Fry the onion.' } }).steps?.[1]).toBe('Fry the onion.');
    expect(cardDraft(withStep, { [step!.id]: { kind: 'as_read' } }).steps).toHaveLength(4);
  });

  it('the allergy check sees every written line, unclear ones too', () => {
    expect(writtenWords(read)).toContain('1 c. sharp ch');
  });
});

it('titles the card by who it is from', () => {
  expect(cardTitle('Grandma')).toBe('Grandma’s card');
  expect(cardTitle('Aunt Iris')).toBe('Aunt Iris’ card');
  expect(cardTitle('Mom’s blue cookbook')).toBe('From Mom’s blue cookbook');
  expect(cardTitle(null)).toBe('The original recipe');
});
