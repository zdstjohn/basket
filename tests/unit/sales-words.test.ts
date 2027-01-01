import { describe, expect, it } from 'vitest';
import { onSaleLine } from '@/lib/sales/words';

describe('onSaleLine', () => {
  it('names three foods at most', () => {
    expect(onSaleLine([])).toBeNull();
    expect(onSaleLine(['a'])).toEqual({ strong: 'On sale:', rest: 'a' });
    expect(onSaleLine(['a', 'b', 'c'])).toEqual({ strong: 'On sale:', rest: 'a, b, c' });
    expect(onSaleLine(['a', 'b', 'c', 'd'])).toEqual({ strong: 'On sale:', rest: 'a, b, c…' });
  });
});
