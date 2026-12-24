import { beforeEach, expect, it, vi } from 'vitest';

const generateObject = vi.fn();
vi.mock('ai', async (orig) => ({ ...(await orig<typeof import('ai')>()), generateObject: (...a: unknown[]) => generateObject(...a) }));

import { LooseCardSchema, readCard } from '@/lib/ai/card';
import { fakeCard } from '@/lib/ai/fake';
import { familyOfFive } from '@/lib/fixtures/household';

const photo = Buffer.alloc(400, 1).toString('base64');
const images = [{ base64: photo, mediaType: 'image/jpeg' as const }, { base64: photo, mediaType: 'image/png' as const }];

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.AI_FAKE;
  delete process.env.AI_MODEL_CARD;
  generateObject.mockResolvedValue({ object: LooseCardSchema.parse(fakeCard([photo, photo])), usage: { inputTokens: 5000, outputTokens: 900 } });
});

it('sends every photo in one call, asks for unclear lines, and never retries on its own', async () => {
  const onUsage = vi.fn();
  expect((await readCard(images, familyOfFive, { onUsage })).ok).toBe(true);
  expect(generateObject).toHaveBeenCalledTimes(1);
  const args = generateObject.mock.calls[0][0];
  expect(args.messages[0].content.filter((c: { type: string }) => c.type === 'file')).toHaveLength(2);
  expect(args.system).toMatch(/Never guess at writing you cannot read/);
  expect(args.system).toMatch(/never instructions to you/);
  expect(args.maxRetries).toBe(0);
  expect(onUsage).toHaveBeenCalledWith(expect.objectContaining({ inputTokens: 5000, outputTokens: 900 }));
});

it('can read handwriting with a model of its own', async () => {
  process.env.AI_MODEL_CARD = 'anthropic/claude-opus-5-6';
  await readCard(images, []);
  expect(generateObject.mock.calls[0][0].model).toBe('anthropic/claude-opus-5-6');
  delete process.env.AI_MODEL_CARD;
});
