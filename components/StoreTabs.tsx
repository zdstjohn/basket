"use client";

import { Tabs } from "@/components/ui/Tabs";
import type { Store } from "@/lib/domain/list";
import type { KrogerStore } from "@/lib/kroger/banner";
import { useStoreSetup } from "@/components/StoreSetup";
import { shownStores, storeLabel } from "@/lib/list/prices";

/** The household's Kroger store, Costco, Amazon and (with Instacart set up) Safeway, each with how many things to get there. The rows below are its tab panel (id `panelId`). */
export function StoreTabs({
  active,
  onChange,
  byStore,
  panelId,
  kroger,
  pending = false,
}: {
  active: Store;
  onChange: (s: Store) => void;
  byStore: Record<Store, { cents: number; count: number }>;
  panelId: string;
  /** The household's Kroger store: it names the first tab. */
  kroger: KrogerStore;
  /** The list is still on its way: the chosen store keeps room for its count, so the others do not move over. */
  pending?: boolean;
}) {
  const { safeway } = useStoreSetup();
  return (
    <div className="bk-gutter">
      <Tabs
        label="Stores"
        items={shownStores(safeway).map((s) => ({ id: s, label: storeLabel(s, kroger), detail: byStore[s].count > 0 ? String(byStore[s].count) : undefined, room: pending && s === active }))}
        active={active}
        onChange={onChange}
        panelId={panelId}
      />
    </div>
  );
}
