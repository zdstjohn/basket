"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createBrowserClient } from "@/lib/db/client";
import { fetchCookSnapshot, loadCook } from "@/lib/cook/load";
import { loadCook as keptCook, saveCook, type CookSnapshot } from "@/lib/cook/store";
import { loadTogether, type TogetherParams } from "@/lib/cook/together-store";
import { todayIn } from "@/lib/domain/weeks";
import { fillFacts } from "@/lib/list/facts-client";

export type TogetherState =
  | { kind: "loading"; gettingSteps: boolean }
  | { kind: "ready"; snaps: CookSnapshot[]; kept: boolean }
  | { kind: "offline_missing" }
  | { kind: "error" };

const LOADING: TogetherState = { kind: "loading", gettingSteps: false };

/** Opens every dish of the dinner, each from the network or from this phone's own copy, as Cook mode does for one. */
export function useTogetherData(household: { id: string; time_zone: string }, params: TogetherParams): { state: TogetherState; reload: () => void } {
  const sb = useMemo(() => createBrowserClient(), []);
  const [state, setState] = useState<TogetherState>(LOADING);
  const [run, setRun] = useState(0);
  const { id: householdId, time_zone: zone } = household;

  useEffect(() => {
    let alive = true;
    const started = () => loadTogether(params, todayIn(zone))?.started === true;
    // Everything lands together: a timeline with a dish missing would tell the cook the wrong time.
    const late = new Map<string, CookSnapshot>();
    const open = (mealId: string) =>
      loadCook({
        mealId,
        fetch: () => fetchCookSnapshot(sb, householdId, mealId, params.nightId),
        cached: () => keptCook(mealId),
        placeToday: started(),
        save: saveCook,
        fill: (id) => fillFacts([id]),
        wait: (ms) => new Promise<void>((r) => setTimeout(r, ms)),
        online: () => navigator.onLine !== false,
        onGettingSteps: () => {
          if (alive) setState((cur) => (cur.kind === "loading" ? { kind: "loading", gettingSteps: true } : cur));
        },
        // Mid-cook a fresh copy brings the people, allergies and amounts at once, but the steps stay put.
        onFresh: (snap) => {
          if (!alive) return;
          late.set(mealId, snap);
          setState((cur) =>
            cur.kind !== "ready"
              ? cur
              : { ...cur, snaps: cur.snaps.map((s) => (s.mealId !== mealId ? s : started() ? { ...snap, steps: s.steps, totalMinutes: s.totalMinutes } : snap)) },
          );
        },
      });
    void Promise.all(params.mealIds.map(open)).then((all) => {
      if (!alive) return;
      const ready = all.flatMap((s) => (s.kind === "ready" ? [s] : []));
      if (ready.length === all.length) {
        const snaps = ready.map(({ snap }) => {
          const fresh = late.get(snap.mealId);
          return !fresh ? snap : started() ? { ...fresh, steps: snap.steps, totalMinutes: snap.totalMinutes } : fresh;
        });
        setState({ kind: "ready", snaps, kept: ready.every((s) => s.kept) });
      } else setState(all.some((s) => s.kind === "offline_missing") ? { kind: "offline_missing" } : { kind: "error" });
    });
    return () => {
      alive = false;
    };
  }, [sb, householdId, zone, params, run]);

  const reload = useCallback(() => {
    setState(LOADING);
    setRun((n) => n + 1);
  }, []);
  return { state, reload };
}
