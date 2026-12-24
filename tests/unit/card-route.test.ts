import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { claimsFrom } from '../helpers/claims';

const getUser = vi.fn();
const getMyHousehold = vi.fn();
const listPeople = vi.fn();
const aiGate = vi.fn();
const recordUsage = vi.fn();

vi.mock('@/lib/db/server', () => ({ createServerClient: async () => ({ auth: { getUser, getClaims: claimsFrom(getUser) } }) }));
vi.mock('@/lib/db/queries/household', () => ({
  getMyHousehold: (...a: unknown[]) => getMyHousehold(...a),
  listPeople: (...a: unknown[]) => listPeople(...a),
}));
vi.mock('@/lib/ai/usage', async (orig) => ({
  ...(await orig<typeof import('@/lib/ai/usage')>()),
  aiGate: (...a: unknown[]) => aiGate(...a),
  recordUsage: (...a: unknown[]) => recordUsage(...a),
}));
vi.mock('@/lib/ai/card', async (orig) => {
  const m = await orig<typeof import('@/lib/ai/card')>();
  return { ...m, readCard: vi.fn(m.readCard) };
});

import { POST } from '@/app/api/recipes/card/route';
import { readCard } from '@/lib/ai/card';

const photo = readFileSync('e2e/fixtures/food.jpg').toString('base64');
const jpeg = (extra = '') => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.from(extra)]).toString('base64');
const req = (body: unknown) =>
  new Request('http://x.test/api', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });

beforeEach(() => {
  vi.clearAllMocks();
  process.env.AI_FAKE = '1';
  getUser.mockResolvedValue({ data: { user: { id: 'u1' } } });
  getMyHousehold.mockResolvedValue({ id: 'h1' });
  listPeople.mockResolvedValue([]);
  aiGate.mockResolvedValue('ok');
});

describe('POST /api/recipes/card', () => {
  it('reads the recipe and records the call', async () => {
    const res = await POST(req({ images: [photo, photo] }));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toMatchObject({ ok: true, read: { name: 'Lentil shepherd’s pie', from: 'Grandma', servings: 6, servingsWritten: false } });
    expect(json.read.items.filter((i: { ask: unknown }) => i.ask)).toHaveLength(2);
    expect(recordUsage).toHaveBeenCalledWith(expect.anything(), 'h1', 'card', 'fake', expect.anything());
  });

  it('says which photo to take again', async () => {
    const res = await POST(req({ images: [photo, jpeg()] }));
    expect(await res.json()).toEqual({ ok: false, pages: [{ page: 1, problem: 'blurry' }] });
  });

  it('401 signed out', async () => {
    getUser.mockResolvedValue({ data: { user: null } });
    expect((await POST(req({ images: [photo] }))).status).toBe(401);
  });

  it.each([[[]], [[photo, photo, photo, photo, photo]], ['x'], [undefined]])('400 for none, five or no list of photos', async (images) => {
    expect((await POST(req({ images }))).status).toBe(400);
    expect(aiGate).not.toHaveBeenCalled();
  });

  it('refuses a photo that is too large or not a photo before anything is paid for', async () => {
    expect((await POST(req({ images: [photo, jpeg('a'.repeat(1_572_864))] }))).status).toBe(413);
    expect((await POST(req({ images: [Buffer.from('hello there').toString('base64')] }))).status).toBe(415);
    expect(aiGate).not.toHaveBeenCalled();
    expect(readCard).not.toHaveBeenCalled();
  });

  it('402 at the cap without a model call', async () => {
    aiGate.mockResolvedValue('cap');
    expect((await POST(req({ images: [photo] }))).status).toBe(402);
    expect(readCard).not.toHaveBeenCalled();
  });

  it('422 when the answer does not fit, still recording the call', async () => {
    expect((await POST(req({ images: [jpeg('broken')] }))).status).toBe(422);
    expect(recordUsage).toHaveBeenCalledTimes(1);
  });

  it('never logs a photo', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(readCard).mockRejectedValueOnce(new Error('boom'));
    expect((await POST(req({ images: [photo] }))).status).toBe(502);
    expect(JSON.stringify(spy.mock.calls)).not.toContain(photo.slice(0, 40));
    spy.mockRestore();
  });
});
