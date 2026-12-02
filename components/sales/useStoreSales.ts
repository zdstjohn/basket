"use client";

// The one read of the store's sales. No store: no request. Each read has a number and only the newest answer for
// the household's current store is kept, so an answer for a store the household just left never shows.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useOffline } from "@/components/verdicts/useDinnerToAsk";
import { createBrowserClient } from "@/lib/db/client";
import { listStoreSales } from "@/lib/db/queries/sales";
import type { Household } from "@/lib/db/rows";
import type { StoreRow } from "@/lib/domain/sales";
import type { Person } from "@/lib/domain/types";
import { todayIn } from "@/lib/domain/weeks";
import { loadSales, saveSales, type CachedSales } from "@/lib/sales/cache";
import { organicFirstFor } from "@/lib/sales/dinners";
import { allergicTo, salesView, type SalesView } from "@/lib/sales/view";

interface Read {
  key: string;
  rows: StoreRow[] | null;
  failed: boolean;
  cached: CachedSales | null;
}

export function useStoreSales(household: Household, people?: Person[] | null): SalesView & { reload(): void } {
  const sb = useMemo(() => createBrowserClient(), []);
  const offline = useOffline();
  const locationId = household.kroger_location_id ?? null;
  const key = `${household.id}:${locationId ?? ""}`;
  const [read, setRead] = useState<Read>({ key, rows: null, failed: false, cached: null });
  // A new household or store starts unanswered: the last store's prices never show under the new one.
  if (read.key !== key) setRead({ key, rows: null, failed: false, cached: null });

  const readNo = useRef(0);
  /** One read; its answer is kept only if no newer read (or leaving) came after it. */
  const load = useCallback(() => {
    const mine = ++readNo.current;
    if (!locationId) return;
    const answer = listStoreSales(sb, household.id).then(
      (rows): Read => {
        saveSales(household.id, { locationId, rows });
        return { key, rows, failed: false, cached: null };
      },
      (): Read => ({ key, rows: null, failed: true, cached: loadSales(household.id) }),
    );
    void answer.then((r) => {
      if (mine === readNo.current) setRead(r);
    });
  }, [sb, household.id, locationId, key]);

  useEffect(() => {
    const reads = readNo;
    load();
    return () => {
      // Leaving: an answer still out is dropped.
      reads.current++;
    };
  }, [load]);

  const reload = useCallback(() => {
    setRead((r) => ({ ...r, rows: null, failed: false }));
    load();
  }, [load]);

  const today = todayIn(household.time_zone);
  const preferOrganic = household.prefer_organic;
  const view = useMemo(() => {
    const fresh = read.key === key;
    return salesView({
      locationId,
      rows: fresh ? read.rows : null,
      failed: fresh && read.failed,
      offline,
      cached: fresh ? read.cached : null,
      today,
      organicFirst: organicFirstFor(preferOrganic),
      allergic: allergicTo(people ?? null),
    });
  }, [read, key, locationId, offline, today, preferOrganic, people]);

  return { ...view, reload };
}
