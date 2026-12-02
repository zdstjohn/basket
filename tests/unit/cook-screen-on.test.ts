import { describe, expect, it } from 'vitest';
import { wakeLockWorks } from '@/lib/cook/screen-on';

const iphone = (v: string) =>
  `Mozilla/5.0 (iPhone; CPU iPhone OS ${v} like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148`;

describe('wakeLockWorks', () => {
  it.each([
    [iphone('18_3_1'), true, true, false],
    [iphone('18_4'), true, true, true],
    [iphone('17_5'), true, true, false],
    [iphone('17_5'), false, true, true],
    [iphone('26_1'), true, true, true],
    [iphone('16_3'), true, false, false],
    ['Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/140 Mobile Safari/537.36', true, true, true],
    ['Mozilla/5.0 (iPad; CPU OS 18_2 like Mac OS X) AppleWebKit/605.1.15', true, true, false],
  ])('wakeLockWorks(%s, %s, %s)', (ua, standalone, api, want) => expect(wakeLockWorks(ua, standalone, api)).toBe(want));
});
