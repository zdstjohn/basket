import { afterEach, describe, expect, it, vi } from 'vitest';
import { newRecipes } from '@/components/add-meal/api';
import type { FreshEntry } from '@/lib/plan/session';

const line = (name: string) => `${JSON.stringify({ option: { title: name }, draft: { name } })}\n`;
const bytes = new TextEncoder();
/** An answer that arrives in these pieces, then ends or breaks. */
function answer(pieces: Uint8Array[], breaks = false) {
  const left = [...pieces];
  const cancel = vi.fn();
  const body = new ReadableStream<Uint8Array>({
    pull(c) {
      const next = left.shift();
      if (next) c.enqueue(next);
      else if (breaks) c.error(new Error('gone'));
      else c.close();
    },
    cancel,
  }, { highWaterMark: 0 });
  const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(body, { headers: { 'content-type': 'application/x-ndjson; charset=utf-8' } }));
  vi.stubGlobal('fetch', fetch);
  return { fetch, cancel };
}
const got: string[] = [];
const keep = (e: FreshEntry) => got.push(e.draft.name) > 0;

afterEach(() => {
  got.length = 0;
  vi.unstubAllGlobals();
});

describe('newRecipes', () => {
  it('hands on each dinner, however the answer is cut up', async () => {
    const all = bytes.encode(line('Jalapeño bake') + line('Rice'));
    answer([all.slice(0, 32), all.slice(32, 33), all.slice(33)]);
    await newRecipes({ cuisines: [], want: 2 }, keep);
    expect(got).toEqual(['Jalapeño bake', 'Rice']);
  });

  it('sends only what was asked for', async () => {
    const { fetch } = answer([]);
    await newRecipes({ cuisines: ['italian'], want: 1, exclude: [], foods: ['rice'], quick: 0, likes: { tastes: [], cravings: [], avoid: ['liver'] } }, keep);
    expect(JSON.parse(fetch.mock.calls[0][1]!.body as string)).toEqual({ cuisines: ['italian'], want: 1, stream: true, foods: ['rice'], avoid: ['liver'] });
  });

  it('hangs up when no more is wanted', async () => {
    const { cancel } = answer([bytes.encode(line('One')), bytes.encode(line('Two'))]);
    await newRecipes({ cuisines: [], want: 2 }, (e) => { got.push(e.draft.name); return false; });
    expect(got).toEqual(['One']);
    await vi.waitFor(() => expect(cancel).toHaveBeenCalled());
  });

  it('a line that drops: dinners that came stand; with none it failed', async () => {
    answer([bytes.encode(line('One'))], true);
    await newRecipes({ cuisines: [], want: 2 }, keep);
    expect(got).toEqual(['One']);
    answer([], true);
    await expect(newRecipes({ cuisines: [], want: 2 }, keep)).rejects.toMatchObject({ kind: 'other' });
  });

  it('a refusal is said by its kind, and an answer without a search has no dinners', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ error: 'slow_down' }, { status: 429 }));
    await expect(newRecipes({ cuisines: [], want: 2 }, keep)).rejects.toMatchObject({ kind: 'slow' });
    vi.stubGlobal('fetch', async () => Response.json({ options: [] }));
    await newRecipes({ cuisines: [], want: 2 }, keep);
    expect(got).toEqual([]);
  });
});
