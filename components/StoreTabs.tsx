"use client";

import { Tabs } from "@/components/ui/Tabs";
import type { Store } from "@/lib/domain/list";
import type { KrogerStore } from "@/lib/kroger/banner";
import { storeLabel } from "@/lib/list/prices";

/** The stores with something on this list, each with how many things to get there; nothing when there is only one. The rows below are its tab panel (id `panelId`). */
export function StoreTabs({
  stores,
  active,
  onChange,
  byStore,
  panelId,
  kroger,
  pending = false,
}: {
  stores: Store[];
  active: Store;
  onChange: (s: Store) => void;
  byStore: Record<Store, { cents: number; count: number }>;
  panelId: string;
  /** The household's Kroger store: it names the first tab. */
  kroger: KrogerStore;
  /** The list is still on its way: the chosen store keeps room for its count, so the others do not move over. */
  pending?: boolean;
}) {
  if (stores.length < 2) return null;
  return (
    <div className="bk-gutter">
      <Tabs
        label="Stores"
        items={stores.map((s) => ({ id: s, label: storeLabel(s, kroger), detail: byStore[s].count > 0 ? String(byStore[s].count) : undefined, room: pending && s === active }))}
        active={active}
        onChange={onChange}
        panelId={panelId}
      />
    </div>
  );
}
