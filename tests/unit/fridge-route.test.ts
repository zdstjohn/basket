import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { claimsFrom } from '../helpers/claims';

const getUser = vi.fn();
const getMyHousehold = vi.fn();
const aiGate = vi.fn();
const recordUsage = vi.fn();

vi.mock('@/lib/db/server', () => ({ createServerClient: async () => ({ auth: { getUser, getClaims: claimsFrom(getUser) } }) }));
vi.mock('@/lib/db/queries/household', () => ({ getMyHousehold: (...a: unknown[]) => getMyHousehold(...a) }));
vi.mock('@/lib/ai/usage', async (orig) => ({
  ...(await orig<typeof import('@/lib/ai/usage')>()),
  aiGate: (...a: unknown[]) => aiGate(...a),
  recordUsage: (...a: unknown[]) => recordUsage(...a),
}));
vi.mock('@/lib/ai/fridge', async (orig) => {
  const m = await orig<typeof import('@/lib/ai/fridge')>();
  return { ...m, seeFridge: vi.fn(m.seeFridge) };
});

import { POST } from '@/app/api/plan/fridge/route';
import { seeFridge } from '@/lib/ai/fridge';

const photo = readFileSync('e2e/fixtures/food.jpg').toString('base64');
const bytes = (head: number[], extra = '') => Buffer.concat([Buffer.from(head), Buffer.from(extra)]).toString('base64');
const JPEG = [0xff, 0xd8, 0xff];
const req = (body: unknown) =>
  new Request('http://x.test/api', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });

beforeEach(() => {
  vi.clearAllMocks();
  process.env.AI_FAKE = '1';
  getUser.mockResolvedValue({ data: { user: { id: 'u1' } } });
  getMyHousehold.mockResolvedValue({ id: 'h1' });
  aiGate.mockResolvedValue('ok');
});

describe('POST /api/plan/fridge', () => {
  it('answers the foods and the ones to ask about, and records the call', async () => {
    const res = await POST(req({ image: photo }));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.foods.map((f: { food: string }) => f.food)).toEqual(['spinach', 'chickpeas', 'eggs', 'zucchini']);
    expect(json.unsure).toEqual([{ food: 'peppers', couldBe: ['tomatoes'] }, { food: 'yogurt', couldBe: [] }]);
    expect(recordUsage).toHaveBeenCalledWith(expect.anything(), 'h1', 'identify', 'fake', expect.anything());
  });

  it('a photo with no food is an empty answer, not an error', async () => {
    const res = await POST(req({ image: bytes(JPEG) }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ foods: [], unsure: [] });
  });

  it('refuses before the gate: signed out, bad body, too large, not an image', async () => {
    getUser.mockResolvedValueOnce({ data: { user: null } });
    expect((await POST(req({ image: photo }))).status).toBe(401);
    expect((await POST(req({}))).status).toBe(400);
    expect((await POST(req({ image: bytes(JPEG, 'a'.repeat(1_572_864)) }))).status).toBe(413);
    expect((await POST(req({ image: Buffer.from('hello there').toString('base64') }))).status).toBe(415);
    expect(aiGate).not.toHaveBeenCalled();
    expect(seeFridge).not.toHaveBeenCalled();
  });

  it.each([['cap', 402], ['slow', 429], ['busy', 429]])('%s: %i without a model call', async (why, status) => {
    aiGate.mockResolvedValue(why);
    expect((await POST(req({ image: photo }))).status).toBe(status);
    expect(seeFridge).not.toHaveBeenCalled();
  });

  it('422 for an unreadable answer, still recorded; 502 when the model fails', async () => {
    expect((await POST(req({ image: bytes(JPEG, 'broken') }))).status).toBe(422);
    expect(recordUsage).toHaveBeenCalledOnce();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.mocked(seeFridge).mockRejectedValueOnce(new Error('down'));
    expect((await POST(req({ image: photo }))).status).toBe(502);
  });
});
