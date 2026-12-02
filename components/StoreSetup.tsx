'use client';

import { createContext, useContext, type ReactNode } from 'react';
import type { KrogerChain } from '@/lib/kroger/banner';

interface StoreSetup {
  cartChains: readonly KrogerChain[];
  safeway: boolean;
}

const DEFAULTS: StoreSetup = { cartChains: ['FRED'], safeway: false };

const StoreSetupContext = createContext<StoreSetup>(DEFAULTS);

/** The server's store setup, handed to the browser once. */
export function StoreSetupProvider({
  cartChains,
  safeway,
  children,
}: StoreSetup & { children: ReactNode }) {
  return <StoreSetupContext.Provider value={{ cartChains, safeway }}>{children}</StoreSetupContext.Provider>;
}

export function useStoreSetup(): StoreSetup {
  return useContext(StoreSetupContext);
}
