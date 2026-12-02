import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const krogerGet = vi.fn();
vi.mock('@/lib/kroger/http', () => ({ krogerGet: (...a: unknown[]) => krogerGet(...a) }));

import { findLocations } from '@/lib/kroger/locations';

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('KROGER_FAKE', '1');
});
afterEach(() => vi.unstubAllEnvs());

describe('findLocations', () => {
  it('sorts Fred Meyer, then QFC, then the rest', async () => {
    const list = await findLocations('98402');
    expect(list.map((l) => [l.chain, l.name])).toEqual([
      ['FRED', 'Fred Meyer - Tacoma-Stevens'],
      ['FRED', 'Fred Meyer - Tacoma-Sprague'],
      ['QFC', 'QFC - Tacoma Proctor'],
    ]);
  });

  it('puts the display name in front of a bare place name', async () => {
    vi.stubEnv('KROGER_FAKE', '');
    krogerGet.mockResolvedValue({
      data: [
        { locationId: '1', chain: 'RALPHS', name: 'Ralphs - LA' },
        { locationId: '2', chain: 'QFC', name: 'Tacoma Proctor' },
        { locationId: '3', chain: 'FRED', name: 'fred meyer-Stevens' },
        { locationId: '4', chain: 'SMITHS' },
        { locationId: '5', chain: 'WHO', name: 'Mystery' },
      ],
    });
    const list = await findLocations('98402');
    expect(list.map((l) => l.name)).toEqual([
      'Fred Meyer - Stevens', 'QFC - Tacoma Proctor', 'Ralphs - LA', 'Smith’s', 'Mystery',
    ]);
  });
});
