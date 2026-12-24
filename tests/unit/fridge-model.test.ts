import { beforeEach, describe, expect, it, vi } from 'vitest';

const generateObject = vi.fn();
vi.mock('ai', async (orig) => ({ ...(await orig<typeof import('ai')>()), generateObject: (...a: unknown[]) => generateObject(...a) }));

import { seeFridge } from '@/lib/ai/fridge';

const image = { base64: 'AAAA', mediaType: 'image/jpeg' as const };

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.AI_FAKE;
});

describe('seeFridge with the real model call (mocked)', () => {
  it('sends the photo as a file part and reads the answer through readFridge', async () => {
    generateObject.mockResolvedValue({
      object: { foods: [{ name: 'Spinach', sure: true, couldBe: ['kale'] }, { name: 'onion', sure: false, couldBe: [] }] },
      usage: { inputTokens: 2000, outputTokens: 90 },
    });
    const onUsage = vi.fn();
    expect(await seeFridge(image, { onUsage })).toEqual({
      foods: [{ food: 'spinach', couldBe: ['kale'] }], unsure: [{ food: 'onion', couldBe: [] }],
    });
    const args = generateObject.mock.calls[0][0];
    expect(args.messages[0].content[1]).toEqual({ type: 'file', mediaType: 'image/jpeg', data: 'AAAA' });
    expect(args.system).toMatch(/never guess/);
    expect(onUsage).toHaveBeenCalledWith(expect.objectContaining({ inputTokens: 2000, outputTokens: 90 }));
  });

  it('reports the cost of a call that timed out', async () => {
    generateObject.mockRejectedValue(new Error('timeout'));
    const onUsage = vi.fn();
    await expect(seeFridge(image, { onUsage })).rejects.toThrow('timeout');
    expect(onUsage).toHaveBeenCalledOnce();
  });
});
