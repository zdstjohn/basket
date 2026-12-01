import { describe, expect, it } from 'vitest';
import { dangerGhost, ghostButton } from '@/lib/ui';

describe('dangerGhost', () => {
  it('is the ghost button with a red label, and no ink colour left to win over it', () => {
    expect(dangerGhost).toContain('text-error');
    expect(dangerGhost).not.toContain('text-ink');
    expect(dangerGhost.replace('text-error', 'text-ink')).toBe(ghostButton);
  });
});
