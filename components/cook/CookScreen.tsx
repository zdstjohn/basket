"use client";

import { useCallback, useMemo, useState, useSyncExternalStore, type ReactElement } from "react";
import { ChevronLeft } from "lucide-react";
import { useOfflineShell } from "@/components/useOfflineShell";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { ErrorBanner, Loading, SkeletonLines } from "@/components/ui/states";
import { useOffline } from "@/components/verdicts/useDinnerToAsk";
import { cookLines } from "@/lib/cook/lines";
import { readCookParams, type CookState } from "@/lib/cook/load";
import { clearPlace, loadPlace, savePlace } from "@/lib/cook/store";
import { todayIn } from "@/lib/domain/weeks";
import { barBottom, cookAction, cookBack, screenTop } from "@/lib/ui";
import { CookStep } from "./CookStep";
import { CookTopBar } from "./CookTopBar";
import { GetReady } from "./GetReady";
import { IngredientsSheet } from "./IngredientsSheet";
import { goWeek } from "./goWeek";
import { useCookData } from "./useCookData";

const OFFLINE_WEEK = "You’re offline. This week opens when you’re back.";

type Household = { id: string; time_zone: string };
type Ready = Extract<CookState, { kind: "ready" }>;

/** Cook mode: Get ready, then one step per screen. The address says which recipe; the page itself holds no household data. */
export function CookScreen({ household }: { household: Household }): ReactElement {
  // The address is read here, not by the page, so one kept page serves every recipe. Null while the server and hydration render.
  const search = useSyncExternalStore(
    () => () => {},
    () => window.location.search,
    () => null,
  );
  const params = useMemo(() => (search === null ? null : readCookParams(search)), [search]);
  const { state, reload } = useCookData(household, params);
  const kept = useOfflineShell(state.kind === "ready", "/cook");
  const offlineReady = kept && state.kind === "ready" && state.kept;

  const [offlineLine, setOfflineLine] = useState(false);
  const leave = useCallback(async () => {
    setOfflineLine((await goWeek()) === "offline");
  }, []);

  const rootProps = offlineReady ? { "data-testid": "cook", "data-offline-ready": "on" } : {};
  const line = offlineLine && (
    <p role="status" className="bk-gutter pb-2 text-small text-ink-soft">
      {OFFLINE_WEEK}
    </p>
  );

  let body: ReactElement;
  if (search === null || (params !== null && state.kind === "loading")) {
    body = (
      <div className={`flex flex-col gap-4 bk-gutter ${screenTop}`}>
        <Loading label="Opening the recipe" />
        <SkeletonLines lines={3} size="body" />
        {state.kind === "loading" && state.gettingSteps && (
          <p role="status" className="text-body text-ink">
            Getting this recipe’s steps…
          </p>
        )}
      </div>
    );
  } else if (params === null || state.kind === "error") {
    body = (
      <div className={`flex flex-col gap-4 bk-gutter ${screenTop}`}>
        <ErrorBanner message="We couldn’t open this recipe." actionLabel={params === null ? undefined : "Try again"} onAction={reload} />
        <Button variant="ghost" className="self-start" onClick={() => void leave()}>
          Back to this week
        </Button>
        {line}
      </div>
    );
  } else if (state.kind === "offline_missing") {
    body = (
      <div className={`flex flex-col gap-4 bk-gutter ${screenTop}`}>
        <h1 className="font-display text-title text-ink">You’re offline, and this recipe isn’t on this phone yet</h1>
        <p className="text-body text-ink-soft">Open it once with signal and it will work without it after that.</p>
        <Button variant="ghost" className="self-start" onClick={() => void leave()}>
          Back to this week
        </Button>
        {line}
      </div>
    );
  } else if (state.kind === "ready") {
    body = <CookReady key={state.snap.mealId} ready={state} household={household} leave={leave} line={line} />;
  } else {
    body = <></>;
  }
  return (
    <div className="flex flex-1 flex-col" {...rootProps}>
      {body}
    </div>
  );
}

function CookReady({
  ready,
  household,
  leave,
  line,
}: {
  ready: Ready;
  household: Household;
  leave: () => Promise<void>;
  line: ReactElement | false;
}): ReactElement {
  const { snap, fromPhone } = ready;
  const offline = useOffline();
  const lines = useMemo(() => cookLines(snap.meal, snap.people, snap.servingsOverride), [snap]);
  const steps = snap.steps && snap.steps.length > 0 ? snap.steps : null;
  const today = todayIn(household.time_zone);

  // −1 is Get ready. A place saved today opens the step she was on, if that step still exists.
  const [step, setStep] = useState(() => {
    const placed = loadPlace(snap.mealId, today);
    return placed !== null && steps !== null && placed < steps.length ? placed : -1;
  });
  const [sheet, setSheet] = useState(false);
  const go = (next: number) => {
    setStep(next);
    if (next >= 0) savePlace(snap.mealId, next, today);
  };
  const done = () => {
    clearPlace(snap.mealId);
    void leave();
  };

  if (steps === null) {
    // Task 6 replaces this with the screen that lets her add steps.
    return (
      <>
        <CookTopBar label="Get ready" name={snap.meal.name} onStop={() => void leave()} />
        <div className="flex flex-1 flex-col gap-4 bk-gutter pt-4 pb-6">
          <h1 className="font-display text-title text-ink">{snap.meal.name}</h1>
          <p className="text-body text-ink">This recipe has no steps yet.</p>
        </div>
        <div className={barBottom}>
          {line}
          <button type="button" className={cookAction} onClick={done}>
            Done cooking
          </button>
        </div>
      </>
    );
  }

  const index = Math.min(step, steps.length - 1);
  const last = index === steps.length - 1;
  return (
    <>
      <CookTopBar
        label={step < 0 ? "Get ready" : `Step ${index + 1} of ${steps.length}`}
        name={snap.meal.name}
        onStop={() => void leave()}
        onIngredients={step < 0 ? undefined : () => setSheet(true)}
      />
      <div className="flex flex-1 flex-col gap-4 bk-gutter pt-4 pb-6">
        {step < 0 ? (
          <GetReady snap={snap} lines={lines} offlineNote={fromPhone && offline} />
        ) : (
          <CookStep snap={snap} steps={steps} index={index} lines={lines} />
        )}
      </div>
      {sheet && <IngredientsSheet snap={snap} lines={lines} onClose={() => setSheet(false)} />}
      <div className={barBottom}>
        {line}
        {step < 0 ? (
          <button type="button" className={cookAction} onClick={() => go(0)}>
            Start with step 1
          </button>
        ) : (
          <div className="flex gap-3">
            {index > 0 && (
              <button type="button" aria-label="Back one step" className={`${cookBack} flex-1`} onClick={() => go(index - 1)}>
                <Icon icon={ChevronLeft} size={22} />
                Back
              </button>
            )}
            <button type="button" className={`${cookAction} flex-[2]`} onClick={last ? done : () => go(index + 1)}>
              {last ? "Done cooking" : "Next step"}
            </button>
          </div>
        )}
      </div>
    </>
  );
}
