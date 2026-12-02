"use client";

import { Tabs } from "@/components/ui/Tabs";
import type { Store } from "@/lib/domain/list";
import { formatMoney } from "@/lib/domain/money-input";
import type { KrogerStore } from "@/lib/kroger/banner";
import { useStoreSetup } from "@/components/StoreSetup";
import { shownStores, storeLabel } from "@/lib/list/prices";

/** The household's Kroger store, Amazon, Costco and (with Instacart set up) Safeway: each shows what you'd spend there and how many things to get. The rows below are its tab panel (id `panelId`). */
export function StoreTabs({
  active,
  onChange,
  byStore,
  panelId,
  kroger,
}: {
  active: Store;
  onChange: (s: Store) => void;
  byStore: Record<Store, { cents: number; count: number }>;
  panelId: string;
  /** The household's Kroger store: it names the first tab. */
  kroger: KrogerStore;
}) {
  const { safeway } = useStoreSetup();
  return (
    <div className="bk-gutter">
      <Tabs
        label="Stores"
        items={shownStores(safeway).map((s) => ({ id: s, label: storeLabel(s, kroger), detail: `${formatMoney(byStore[s].cents)} · ${byStore[s].count}` }))}
        active={active}
        onChange={onChange}
        panelId={panelId}
      />
    </div>
  );
}
