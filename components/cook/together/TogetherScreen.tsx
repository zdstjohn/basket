"use client";

import { useCallback, useEffect, useRef, useState, type ReactElement } from "react";
import { useOfflineShell } from "@/components/useOfflineShell";
import { Button } from "@/components/ui/Button";
import { ErrorBanner, Loading, SkeletonLines } from "@/components/ui/states";
import { AfterDinner, useDinnerToRate } from "@/components/verdicts/AfterDinner";
import { useOffline } from "@/components/verdicts/useDinnerToAsk";
import { unlockSound } from "@/lib/cook/ring";
import type { TogetherParams } from "@/lib/cook/together-store";
import { screenTop } from "@/lib/ui";
import { goWeek } from "../goWeek";
import { TogetherReady } from "./TogetherReady";
import { useTogetherData } from "./useTogetherData";

/** Cook mode for a dinner with sides: one timeline, then one step at a time across every dish. */
export function TogetherScreen({ household, params }: { household: { id: string; time_zone: string }; params: TogetherParams }): ReactElement {
  const { state, reload } = useTogetherData(household, params);
  const kept = useOfflineShell(state.kind === "ready", "/cook");
  const [offlineLine, setOfflineLine] = useState(false);
  const leave = useCallback(async () => {
    setOfflineLine((await goWeek()) === "offline");
  }, []);

  // As in CookScreen: sound may only start inside a click, so the first tap of any kind unlocks it.
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    el.addEventListener("click", unlockSound, true);
    return () => el.removeEventListener("click", unlockSound, true);
  }, []);

  const line = offlineLine && (
    <p role="status" className="pb-2 text-small text-ink-soft">
      You’re offline. This week opens when you’re back.
    </p>
  );
  const back = (
    <Button variant="ghost" className="self-start" onClick={() => void leave()}>
      Back to this week
    </Button>
  );

  // The dinner itself is asked about, not its sides.
  const toRate = useDinnerToRate(household, params.nightId, params.mealIds[0]);
  const offline = useOffline();
  const [rating, setRating] = useState(false);
  const canRate = toRate !== null && !offline && state.kind === "ready" && state.snaps[0].people.length > 0;
  const finish = async () => {
    if (canRate) setRating(true);
    else await leave();
  };

  let body: ReactElement;
  if (rating && toRate && state.kind === "ready") {
    return <AfterDinner householdId={household.id} dinner={toRate} snap={state.snaps[0]} onLeave={leave} line={line} />;
  } else if (state.kind === "ready") {
    body = <TogetherReady snaps={state.snaps} params={params} zone={household.time_zone} leave={leave} finish={finish} line={line} />;
  } else if (state.kind === "loading") {
    body = (
      <>
        <Loading label="Opening the recipes" />
        <SkeletonLines lines={3} size="body" />
        {state.gettingSteps && (
          <p role="status" className="text-body text-ink">
            Getting the steps…
          </p>
        )}
      </>
    );
  } else if (state.kind === "error") {
    body = (
      <>
        <ErrorBanner message="We couldn’t open these recipes." actionLabel="Try again" onAction={reload} />
        {back}
        {line}
      </>
    );
  } else {
    body = (
      <>
        <h1 className="font-display text-title text-ink">You’re offline, and part of this dinner isn’t on this phone yet</h1>
        <p className="text-body text-ink-soft">Open it once with signal and it will work without it after that.</p>
        {back}
        {line}
      </>
    );
  }
  return (
    <div
      ref={rootRef}
      className={`flex flex-1 flex-col ${state.kind === "ready" ? "" : `gap-4 bk-gutter ${screenTop}`}`}
      {...(kept && state.kind === "ready" && state.kept ? { "data-testid": "cook", "data-offline-ready": "on" } : {})}
    >
      {body}
    </div>
  );
}
