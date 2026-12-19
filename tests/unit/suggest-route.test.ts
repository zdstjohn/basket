import { beforeEach, describe, expect, it, vi } from 'vitest';
import { claimsFrom } from '../helpers/claims';
import { familyOfFive } from '@/lib/fixtures/household';

const getUser = vi.fn();
const getMyHousehold = vi.fn();
const aiGate = vi.fn();
const recordUsage = vi.fn();
const listFavorites = vi.fn();
const getMeals = vi.fn();
const findWeek = vi.fn();
const listWeekMeals = vi.fn();

vi.mock('@/lib/db/server', () => ({ createServerClient: async () => ({ auth: { getUser, getClaims: claimsFrom(getUser) } }) }));
vi.mock('@/lib/db/queries/household', () => ({
  getMyHousehold: (...a: unknown[]) => getMyHousehold(...a),
  listPeople: async () => familyOfFive,
}));
vi.mock('@/lib/db/queries/meals', async (orig) => ({
  ...(await orig<typeof import('@/lib/db/queries/meals')>()),
  listFavorites: (...a: unknown[]) => listFavorites(...a),
  getMeals: (...a: unknown[]) => getMeals(...a),
}));
vi.mock('@/lib/db/queries/weeks', async (orig) => ({
  ...(await orig<typeof import('@/lib/db/queries/weeks')>()),
  findWeek: (...a: unknown[]) => findWeek(...a),
  listWeekMeals: (...a: unknown[]) => listWeekMeals(...a),
}));
vi.mock('@/lib/ai/usage', async (orig) => ({
  ...(await orig<typeof import('@/lib/ai/usage')>()),
  aiGate: (...a: unknown[]) => aiGate(...a),
  recordUsage: (...a: unknown[]) => recordUsage(...a),
}));
vi.mock('@/lib/ai/provider', async (orig) => {
  const m = await orig<typeof import('@/lib/ai/provider')>();
  return { ...m, generateStructured: vi.fn(m.generateStructured) };
});

import { POST } from '@/app/api/meals/suggest/route';
import { generateStructured, UnreadableError } from '@/lib/ai/provider';
import { suggestPrompt } from '@/lib/suggest/prompt';

const F1 = '11111111-1111-4111-8111-111111111111';
const F2 = '22222222-2222-4222-8222-222222222222';
const req = (body: unknown) =>
  new Request('http://x.test/api', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });

beforeEach(() => {
  vi.clearAllMocks();
  process.env.AI_FAKE = '1';
  getUser.mockResolvedValue({ data: { user: { id: 'u1' } } });
  getMyHousehold.mockResolvedValue({ id: 'h1', week_start: 'mon', time_zone: 'America/Los_Angeles', budget_cents: 20000 });
  aiGate.mockResolvedValue('ok');
  listFavorites.mockResolvedValue([{ id: F1, name: 'Chicken tacos' }, { id: F2, name: 'Veggie curry' }]);
  findWeek.mockResolvedValue({ id: 'w1' });
  listWeekMeals.mockResolvedValue([{ meal_id: F1, day: 'mon', slot: 'dinner' }]);
  getMeals.mockResolvedValue([{ id: F1, name: 'Chicken tacos' }]);
});

describe('POST /api/meals/suggest', () => {
  it('400 on a bad body, without taking the gate', async () => {
    for (const body of [{ asks: [] }, { asks: ['x'.repeat(501)] }, {}]) {
      expect((await POST(req(body))).status).toBe(400);
    }
    expect(aiGate).not.toHaveBeenCalled();
  });

  it("the gate's refusal is answered as is, with no model call", async () => {
    aiGate.mockResolvedValue('cap');
    const res = await POST(req({ asks: ['tacos'] }));
    expect(res.status).toBe(402);
    expect(await res.json()).toEqual({ error: 'cap_reached' });
    expect(generateStructured).not.toHaveBeenCalled();
  });

  it('with AI_FAKE=1 it answers two favorites and one new idea', async () => {
    const res = await POST(req({ asks: ['something quick'] }));
    expect(res.status).toBe(200);
    const { ideas } = (await res.json()) as { ideas: { kind: string; mealId?: string; title?: string }[] };
    expect(ideas.map((i) => i.mealId ?? i.title)).toEqual([F1, F2, 'Sheet-pan chicken fajitas']);
  });

  it('drops favorites that are not the household’s', async () => {
    vi.mocked(generateStructured).mockResolvedValueOnce({
      object: { ideas: [{ kind: 'favorite', mealId: F1, why: 'w' }, { kind: 'favorite', mealId: 'not-ours', why: 'w' }] },
      model: 'm',
      usage: { inputTokens: 1, outputTokens: 1 },
    });
    const { ideas } = (await (await POST(req({ asks: ['x'] }))).json()) as { ideas: { mealId?: string }[] };
    expect(ideas.map((i) => i.mealId)).toEqual([F1]);
  });

  it('records the model call, also when its answer was unreadable', async () => {
    await POST(req({ asks: ['x'] }));
    expect(recordUsage).toHaveBeenCalledTimes(1);
    expect(recordUsage.mock.calls[0][2]).toBe('parse');
    recordUsage.mockClear();
    vi.mocked(generateStructured).mockImplementationOnce(async (args) => {
      args.onUsage?.({ model: 'm', inputTokens: 5, outputTokens: 5 });
      throw new UnreadableError({ inputTokens: 5, outputTokens: 5 });
    });
    const res = await POST(req({ asks: ['x'] }));
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'suggest_failed' });
    expect(recordUsage).toHaveBeenCalledTimes(1);
  });

  it('a week not made yet has nothing planned, and is not created', async () => {
    findWeek.mockResolvedValue(null);
    expect((await POST(req({ asks: ['x'] }))).status).toBe(200);
    expect(listWeekMeals).not.toHaveBeenCalled();
  });
});

describe('suggestPrompt', () => {
  it('lists every allergy and won’t-eat, each favorite as "- [id] name", the planned dinners and the asks', () => {
    const people = [
      { ...familyOfFive[0], allergies: ['peanuts'], dislikes: ['mushrooms'] },
      ...familyOfFive.slice(1),
    ];
    const { system, prompt } = suggestPrompt({
      asks: ['something quick', 'no rice'],
      people,
      favorites: [{ id: F1, name: 'Chicken tacos' }],
      planned: ['Veggie curry'],
      budgetDollars: 200,
    });
    expect(system).toMatch(/3 to 5/);
    expect(prompt).toContain('peanuts');
    expect(prompt).toContain('mushrooms');
    expect(prompt).toContain('vegetarian');
    expect(prompt).toContain(`- [${F1}] Chicken tacos`);
    expect(prompt).toContain('Veggie curry');
    expect(prompt.indexOf('something quick')).toBeLessThan(prompt.indexOf('no rice'));
    expect(prompt).toContain('$200');
  });
});
