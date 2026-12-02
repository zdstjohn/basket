"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createBrowserClient } from "@/lib/db/client";
import { fetchCookSnapshot, loadCook, type CookState } from "@/lib/cook/load";
import { loadCook as keptCook, loadPlace, saveCook, type CookSnapshot } from "@/lib/cook/store";
import { todayIn } from "@/lib/domain/weeks";
import { fillFacts } from "@/lib/list/facts-client";

const LOADING: CookState = { kind: "loading", gettingSteps: false };

/** Opens the recipe: from the network, or from this phone's own copy. A null `params` opens nothing (the screen says so). */
export function useCookData(
  household: { id: string; time_zone: string },
  params: { mealId: string; nightId: string | null } | null,
): { state: CookState; reload: () => void; setSnap: (s: CookSnapshot) => void } {
  const sb = useMemo(() => createBrowserClient(), []);
  const [state, setState] = useState<CookState>(LOADING);
  const [run, setRun] = useState(0);
  const mealId = params?.mealId ?? null;
  const nightId = params?.nightId ?? null;
  const { id: householdId, time_zone: zone } = household;

  useEffect(() => {
    if (mealId === null) return;
    let alive = true;
    const today = todayIn(zone);
    void loadCook({
      mealId,
      fetch: () => fetchCookSnapshot(sb, householdId, mealId, nightId),
      cached: () => keptCook(mealId),
      placeToday: loadPlace(mealId, today) !== null,
      save: saveCook,
      fill: (id) => fillFacts([id]),
      wait: (ms) => new Promise<void>((r) => setTimeout(r, ms)),
      online: () => navigator.onLine !== false,
      onGettingSteps: () => {
        if (alive) setState({ kind: "loading", gettingSteps: true });
      },
      // A fresh copy replaces the screen's while it is still Get ready (no place saved). Mid-cook it brings the people,
      // allergy flags, amounts and notes at once, but the steps on screen stay put so she never jumps a step.
      onFresh: (snap, kept) => {
        if (!alive) return;
        if (loadPlace(mealId, today) === null) {
          setState({ kind: "ready", snap, fromPhone: false, kept });
          return;
        }
        setState((cur) =>
          cur.kind === "ready" && cur.snap.mealId === snap.mealId
            ? { kind: "ready", snap: { ...snap, steps: cur.snap.steps }, fromPhone: false, kept }
            : cur,
        );
      },
    }).then((s) => {
      if (alive) setState(s);
    });
    return () => {
      alive = false;
    };
  }, [sb, householdId, zone, mealId, nightId, run]);

  const reload = useCallback(() => {
    setState(LOADING);
    setRun((n) => n + 1);
  }, []);
  const setSnap = useCallback((snap: CookSnapshot) => {
    setState((cur) => (cur.kind === "ready" ? { ...cur, snap } : cur));
  }, []);
  return { state, reload, setSnap };
}
