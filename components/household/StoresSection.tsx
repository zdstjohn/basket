"use client";

import { Disclosure } from "@/components/household/Disclosure";
import { useId, useMemo, useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { Sheet, useSheetClose } from "@/components/Sheet";
import { Icon } from "@/components/ui/Icon";
import { RadioRows } from "@/components/ui/RadioRows";
import { ErrorBanner } from "@/components/ui/states";
import { Switch } from "@/components/ui/Switch";
import { createBrowserClient } from "@/lib/db/client";
import { updateHousehold } from "@/lib/db/queries/household";
import { setCategoryStore } from "@/lib/db/queries/list";
import type { Household } from "@/lib/db/rows";
import type { Store } from "@/lib/domain/list";
import { GROUPS } from "@/lib/list/groups";
import type { KrogerStore } from "@/lib/kroger/banner";
import { useStoreSetup } from "@/components/StoreSetup";
import { shownStores, storeLabel } from "@/lib/list/prices";

type Group = (typeof GROUPS)[number];

/** The store choices for one kind of food. Choosing saves and closes the sheet. */
function StoreRows({ kind, current, kroger, onChoose }: { kind: string; current: Store; kroger: KrogerStore; onChoose: (store: Store) => void }) {
  const name = useId();
  const { safeway } = useStoreSetup();
  const close = useSheetClose();
  return (
    <div className="px-4 pb-4">
      <RadioRows
        label={kind}
        name={name}
        options={shownStores(safeway).map((s) => ({ value: s, label: storeLabel(s, kroger) }))}
        value={current}
        onChange={(store) => {
          onChoose(store);
          close();
        }}
      />
    </div>
  );
}

/** Which store each kind of food usually comes from. Single items can still be moved on the list. */
/** `kroger` is the household's chosen Kroger store as the screen holds it now, so a new choice shows at once. */
export function StoresSection({ household, kroger, chosen: hasStore, connected, startOpen, children }: {
  household: Household;
  kroger: KrogerStore;
  /** A store has been picked. */
  chosen: boolean;
  connected: boolean;
  startOpen: boolean;
  /** The stores themselves: picking one, and connecting its account. */
  children: ReactNode;
}) {
  const sb = useMemo(() => createBrowserClient(), []);
  const [chosen, setChosen] = useState<Record<string, unknown>>((household.category_store ?? {}) as Record<string, unknown>);
  const [error, setError] = useState(false);
  const [open, setOpen] = useState<Group | null>(null);
  const organicNote = useId();
  const [organic, setOrganic] = useState(household.prefer_organic);
  const [organicError, setOrganicError] = useState(false);

  const { safeway } = useStoreSetup();
  // A saved Safeway shows as the Kroger store while Instacart is off; it stays saved, as every other kind's choice does.
  const storeOf = (g: Group): Store => {
    const raw = chosen[g.roles[0]];
    return (shownStores(safeway) as unknown[]).includes(raw) ? (raw as Store) : "fred_meyer";
  };

  async function choose(roles: Group["roles"], store: Store) {
    const before = chosen;
    setError(false);
    setChosen({ ...chosen, ...Object.fromEntries(roles.map((r) => [r, store])) });
    try {
      setChosen(await setCategoryStore(sb, household.id, before, roles, store));
    } catch {
      setChosen(before);
      setError(true);
    }
  }

  // Shown at once; put back with an error when it can't be saved.
  async function chooseOrganic(on: boolean) {
    setOrganicError(false);
    setOrganic(on);
    try {
      await updateHousehold(sb, household.id, { prefer_organic: on });
    } catch {
      setOrganic(!on);
      setOrganicError(true);
    }
  }

  // "Fred Meyer first, then Costco": the stores in use, the one with the most kinds of food first.
  const used = shownStores(safeway)
    .map((st) => ({ name: storeLabel(st, kroger), kinds: GROUPS.filter((g) => storeOf(g) === st).length }))
    .filter((u) => u.kinds > 0)
    .sort((a, b) => b.kinds - a.kinds);
  const mostly = used.length === 1 ? `Everything from ${used[0].name}` : `${used[0].name} first, then ${used.slice(1).map((u) => u.name).join(" and ")}`;

  return (
    <Disclosure title="Stores" anchor="stores" startOpen={startOpen} detail={hasStore ? `${mostly}${connected ? ", connected" : ""}` : "Pick your store for real shelf prices"}>
      {children}
      <h4 className="pt-2 font-display text-title text-ink">What comes from where</h4>
      <p className="text-small text-ink-soft">The shopping list sorts each kind of food to this store.</p>
      <ul className="divide-y divide-line">
        {GROUPS.map((g) => {
          const store = storeLabel(storeOf(g), kroger);
          return (
            <li key={g.id}>
              <button
                type="button"
                aria-label={`${g.title}, ${store}`}
                onClick={() => setOpen(g)}
                className="flex min-h-13 w-full items-center gap-3 py-2 text-left text-ink"
              >
                <span className="min-w-0 flex-1 text-body">{g.title}</span>
                <span className="text-small text-ink-soft">{store}</span>
                <Icon icon={ChevronRight} size={18} className="text-ink-soft" />
              </button>
            </li>
          );
        })}
      </ul>
      {error && <ErrorBanner message="That didn’t save. Try again." />}
      <div className="flex min-h-13 items-center gap-3 py-2">
        <span className="min-w-0 flex-1">
          <span className="block text-body text-ink">
            Prefer organic
          </span>
          <span id={organicNote} className="block text-small text-ink-soft">
            Produce, dairy and eggs, meat, and beans and tofu. Organic costs more; your total shows it.
          </span>
        </span>
        <Switch label="Prefer organic" describedBy={organicNote} checked={organic} onChange={(on) => void chooseOrganic(on)} />
      </div>
      {organicError && <ErrorBanner message="That didn’t save. Try again." />}
      {open && (
        <Sheet label={open.title} title={open.title} onClose={() => setOpen(null)}>
          <StoreRows kind={open.title} current={storeOf(open)} kroger={kroger} onChoose={(s) => void choose(open.roles, s)} />
        </Sheet>
      )}
    </Disclosure>
  );
}
