// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { StoreSetupProvider, useStoreSetup } from '@/components/StoreSetup';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Probe() {
  const s = useStoreSetup();
  return <p>{`${s.cartChains.join('+')}|${String(s.safeway)}`}</p>;
}

function render(node: React.ReactElement): string {
  const el = document.createElement('div');
  const root = createRoot(el);
  act(() => root.render(node));
  const text = el.textContent ?? '';
  act(() => root.unmount());
  return text;
}

describe('StoreSetupProvider', () => {
  it('gives children the server values', () => {
    expect(render(<StoreSetupProvider cartChains={['FRED', 'QFC']} safeway><Probe /></StoreSetupProvider>)).toBe('FRED+QFC|true');
  });
  it('defaults outside a provider', () => {
    expect(render(<Probe />)).toBe('FRED|false');
  });
});
