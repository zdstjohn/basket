"use client";

import { useMediaQuery, WIDE_QUERY } from "@/lib/useMediaQuery";
import { AllergyBox } from "@/components/flags/AllergyBox";
import { ReadyList } from "@/components/cook/GetReady";
import { mealFlags } from "@/lib/domain/flags";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactElement,
} from "react";
import { useOfflineShell } from "@/components/useOfflineShell";
import { Button } from "@/components/ui/Button";
import { Photo } from "@/components/ui/Photo";
import { ErrorBanner, Loading, SkeletonLines } from "@/components/ui/states";
import { AfterDinner, useDinnerToRate } from "@/components/verdicts/AfterDinner";
import { useOffline } from "@/components/verdicts/useDinnerToAsk";
import { cookLines } from "@/lib/cook/lines";
import { readCookParams, type CookState } from "@/lib/cook/load";
import { unlockSound } from "@/lib/cook/ring";
import {
  clearPlace,
  loadPlace,
  savePlace,
  type CookSnapshot,
} from "@/lib/cook/store";
import { photoVerdict } from "@/lib/photos/verdict";
import { findTimes, isDone } from "@/lib/cook/timers";
import { todayIn } from "@/lib/domain/weeks";
import { barBottom, cookAction, cookBack, screenTop } from "@/lib/ui";
import { CardSheet } from "@/components/cards/CardSheet";
import { CookStep } from "./CookStep";
import { CookTopBar } from "./CookTopBar";
import { GetReady } from "./GetReady";
import { AddStepsSheet } from "./AddStepsSheet";
import { IngredientsSheet } from "./IngredientsSheet";
import { LeaveSheet } from "./LeaveSheet";
import { NoSteps } from "./NoSteps";
import { SetTimerSheet } from "./SetTimerSheet";
import { TimerButton, TIMERS_RING_WHILE_OPEN } from "./TimerButton";
import { TimerDone } from "./TimerDone";
import { TimerStrip } from "./TimerStrip";
import { goWeek } from "./goWeek";
import { useCookData } from "./useCookData";
import { useScreenOn } from "./useScreenOn";
import { useTimers } from "./useTimers";

const OFFLINE_WEEK = "You’re offline. This week opens when you’re back.";
const SCREEN_ON = "The screen stays on while you cook.";
const SCREEN_MAY_DIM =
  "This phone may dim the screen while you cook. Tap it now and then to keep it awake.";

function ScreenOnLine({ state }: { state: "on" | "cant" }): ReactElement {
  return (
    <p className="text-small text-ink-soft">
      {state === "on" ? SCREEN_ON : SCREEN_MAY_DIM}
    </p>
  );
}

/** Where the photo is held on each step: close enough to feel nearer, never so close that it blurs. */
const LOOKS = ["translate(-5%, -6%) scale(1.26)", "translate(7%, 5%) scale(1.32)", "translate(-3%, 7%) scale(1.22)", "translate(6%, -5%) scale(1.3)"];

type Household = { id: string; time_zone: string };
type Ready = Extract<CookState, { kind: "ready" }>;

/** Cook mode: Get ready, then one step per screen. The address says which recipe; the page itself holds no household data. */
export function CookScreen({
  household,
}: {
  household: Household;
}): ReactElement {
  // The address is read here, not by the page, so one kept page serves every recipe. Null while the server and hydration render.
  const search = useSyncExternalStore(
    () => () => {},
    () => window.location.search,
    () => null,
  );
  const params = useMemo(
    () => (search === null ? null : readCookParams(search)),
    [search],
  );
  const { state, reload, setSnap } = useCookData(household, params);
  const kept = useOfflineShell(state.kind === "ready", "/cook");
  const offlineReady = kept && state.kind === "ready" && state.kept;

  const [offlineLine, setOfflineLine] = useState(false);
  const leave = useCallback(async () => {
    setOfflineLine((await goWeek()) === "offline");
  }, []);

  // Sound may only start inside a click, pointerup or touchend, never pointerdown: a phone refuses it there.
  // So this listens for click, in the capture phase, to unlock it on the first tap of any kind. Do not move it to pointerdown.
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    el.addEventListener("click", unlockSound, true);
    return () => el.removeEventListener("click", unlockSound, true);
  }, []);

  const rootProps = offlineReady
    ? { "data-testid": "cook", "data-offline-ready": "on" }
    : {};
  const line = offlineLine && (
    <p role="status" className="bk-gutter pb-2 text-small text-ink-soft">
      {OFFLINE_WEEK}
    </p>
  );

  // Done cooking tonight's dinner asks how it was; anything else goes straight back to the week.
  const toRate = useDinnerToRate(household, params?.nightId ?? null, params?.mealId ?? null);
  const offline = useOffline();
  const [rating, setRating] = useState(false);
  const finish = useCallback(async () => {
    if (toRate && !offline) setRating(true);
    else await leave();
  }, [toRate, offline, leave]);

  let body: ReactElement;
  if (rating && toRate && state.kind === "ready") {
    body = <AfterDinner householdId={household.id} dinner={toRate} snap={state.snap} onLeave={leave} line={line} />;
  } else if (search === null || (params !== null && state.kind === "loading")) {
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
        <ErrorBanner
          message="We couldn’t open this recipe."
          actionLabel={params === null ? undefined : "Try again"}
          onAction={reload}
        />
        <Button
          variant="ghost"
          className="self-start"
          onClick={() => void leave()}
        >
          Back to this week
        </Button>
        {line}
      </div>
    );
  } else if (state.kind === "offline_missing") {
    body = (
      <div className={`flex flex-col gap-4 bk-gutter ${screenTop}`}>
        <h1 className="font-display text-title text-ink">
          You’re offline, and this recipe isn’t on this phone yet
        </h1>
        <p className="text-body text-ink-soft">
          Open it once with signal and it will work without it after that.
        </p>
        <Button
          variant="ghost"
          className="self-start"
          onClick={() => void leave()}
        >
          Back to this week
        </Button>
        {line}
      </div>
    );
  } else if (state.kind === "ready") {
    body = (
      <CookReady
        key={state.snap.mealId}
        ready={state}
        household={household}
        leave={leave}
        finish={state.snap.people.length > 0 ? finish : leave}
        line={line}
        setSnap={setSnap}
      />
    );
  } else {
    body = <></>;
  }
  return (
    <div ref={rootRef} className="flex flex-1 flex-col" {...rootProps}>
      {body}
    </div>
  );
}

function CookReady({
  ready,
  household,
  leave,
  finish,
  line,
  setSnap,
}: {
  ready: Ready;
  household: Household;
  leave: () => Promise<void>;
  /** After Done cooking. */
  finish: () => Promise<void>;
  line: ReactElement | false;
  setSnap: (s: CookSnapshot) => void;
}): ReactElement {
  const { snap, fromPhone } = ready;
  const offline = useOffline();
  const lines = useMemo(
    () => cookLines(snap.meal, snap.people, snap.servingsOverride),
    [snap],
  );
  const steps = snap.steps && snap.steps.length > 0 ? snap.steps : null;
  const today = todayIn(household.time_zone);

  // −1 is Get ready. A place saved today opens the step she was on, if that step still exists.
  const [step, setStep] = useState(() => {
    const placed = loadPlace(snap.mealId, today);
    return placed !== null && steps !== null && placed < steps.length
      ? placed
      : -1;
  });
  const [sheet, setSheet] = useState(false);
  const [card, setCard] = useState(false);
  const [timerSheet, setTimerSheet] = useState(false);
  // Fixed when it opens: what the screen showed then. Null is the meal with no steps.
  const [editing, setEditing] = useState<{ was: string[] | null } | null>(null);
  const [leaving, setLeaving] = useState<"stop" | "done" | null>(null);
  const timers = useTimers();
  const wide = useMediaQuery(WIDE_QUERY);
  const screenOn = useScreenOn(true);
  const go = (next: number) => {
    setStep(next);
    if (next >= 0) savePlace(snap.mealId, next, today);
  };
  const done = () => {
    clearPlace(snap.mealId);
    void finish();
  };
  // Leaving with a timer on the phone asks first: it only rings while this screen is open.
  const askLeave = (how: "stop" | "done") => {
    if (timers.timers.length > 0) setLeaving(how);
    else if (how === "done") done();
    else void leave();
  };
  const oldestDone = timers.done[0];
  // The dish leads the screen while its photo is there; one that will not load (no signal) or is too small gives its room back.
  const [noPhoto, setNoPhoto] = useState(false);
  const photo = !noPhoto && snap.photo && photoVerdict("hero", snap.photo.width) === "ok" ? snap.photo : null;
  // Each step looks at another part of the dish; the last one, and Get ready, at all of it.
  const look = steps === null || step < 0 || step >= steps.length - 1 ? undefined : LOOKS[step % LOOKS.length];
  const picture = (className: string) =>
    photo && (
      <Photo
        look={look ?? "none"}
        src={photo.src}
        name={snap.meal.name}
        crop="hero"
        preview={photo.preview}
        width={photo.width}
        priority
        hint={false}
        onDemote={() => setNoPhoto(true)}
        onFallback={() => setNoPhoto(true)}
        className={className}
      />
    );
  const top = (onIngredients?: () => void) => (
    <>
      <CookTopBar onPhoto={!!photo && !wide} onStop={() => askLeave("stop")} onIngredients={onIngredients} onCard={snap.card ? () => setCard(true) : undefined}>
        {oldestDone && (
          <TimerDone
            timer={oldestDone}
            mealId={snap.mealId}
            onStop={() => timers.stop(oldestDone.id)}
            onMore={() => timers.more(oldestDone.id)}
          />
        )}
      </CookTopBar>
      {!wide && picture("aspect-auto! h-[28.6svh] min-h-44 w-full shrink-0")}
    </>
  );
  const strip = (
    <TimerStrip
      timers={timers}
      mealId={snap.mealId}
      stepCount={steps?.length ?? 0}
      shownStep={steps && step >= 0 ? Math.min(step, steps.length - 1) : null}
      onStep={(i) => setStep(i)}
    />
  );
  const leaveSheet = leaving && (
    <LeaveSheet
      timers={timers}
      onKeep={() => setLeaving(null)}
      onLeave={() => {
        if (leaving === "done") done();
        else void leave();
      }}
    />
  );

  const addSheet = editing && (
    <AddStepsSheet
      snap={snap}
      was={editing.was}
      onClose={() => setEditing(null)}
      onSaved={(next, closing) => {
        setSnap(next);
        // Steps just added open at step 1.
        if (closing && editing.was === null) go(0);
      }}
    />
  );
  const doneBar = (
    <div className={barBottom}>
      {line}
      <button
        type="button"
        className={cookAction}
        onClick={() => askLeave("done")}
      >
        Done cooking
      </button>
    </div>
  );

  // One place for the sheet, whichever screen is under it: steps arriving from the other phone must not close it.
  const withSheet = (view: ReactElement): ReactElement => (
    <>
      {view}
      {addSheet}
      {card && snap.card && <CardSheet paths={snap.card.paths} from={snap.card.from} onClose={() => setCard(false)} />}
    </>
  );

  if (steps === null) {
    return withSheet(
      <>
        <NoSteps
          snap={snap}
          lines={lines}
          top={top()}
          strip={strip}
          footer={doneBar}
          screenOn={screenOn}
          timerRunning={timers.timers.some((t) => !isDone(t, timers.now))}
          onSetTimer={() => setTimerSheet(true)}
          onAdd={() => setEditing({ was: null })}
        />
        {timerSheet && (
          <SetTimerSheet
            mealId={snap.mealId}
            mealName={snap.meal.name}
            timers={timers}
            onClose={() => setTimerSheet(false)}
          />
        )}
        {leaveSheet}
      </>,
    );
  }

  const index = Math.min(step, steps.length - 1);
  const last = index === steps.length - 1;
  const found = step < 0 ? [] : findTimes(steps[index]);
  return withSheet(
    <>
      {top(step < 0 || wide ? undefined : () => setSheet(true))}
      {strip}
      <div className="flex flex-1 flex-col wide:flex-row">
        {/* A propped iPad or a laptop: the ingredients stay beside the step (a phone opens them in a sheet). */}
        {wide && step >= 0 && (
          <aside
            data-testid="cook-side-ingredients"
            aria-label="Ingredients"
            className="w-[40%] shrink-0 border-r border-line bk-gutter pb-6"
          >
            <div className="flex flex-col gap-4">
              {picture("rounded-md aspect-[16/10]!")}
              {/* The same as the phone's Ingredients sheet: the allergy box first, then what you need. */}
              <AllergyBox flags={snap.people.length === 0 ? [] : mealFlags(snap.meal, snap.people)} people={snap.people} className="" />
              <ReadyList snap={snap} lines={lines} />
            </div>
          </aside>
        )}
        <div className="flex flex-1 flex-col gap-4 bk-gutter pt-4 pb-6">
          {step < 0 ? (
            <GetReady
              snap={snap}
              lines={lines}
              offlineNote={fromPhone && offline}
              below={<ScreenOnLine state={screenOn} />}
            />
          ) : (
            <CookStep
              snap={snap}
              steps={steps}
              index={index}
              lines={lines}
              timers={found.map((t) => (
                <TimerButton
                  key={t.at}
                  mealId={snap.mealId}
                  mealName={snap.meal.name}
                  step={steps[index]}
                  index={index}
                  found={t}
                  timers={timers}
                />
              ))}
              timerNote={
                found.length > 0 ? (
                  <p className="text-small text-ink-soft">
                    {TIMERS_RING_WHILE_OPEN}
                  </p>
                ) : undefined
              }
            />
          )}
        </div>
      </div>
      {sheet && (
        <IngredientsSheet
          snap={snap}
          lines={lines}
          onClose={() => setSheet(false)}
          onSetTimer={() => {
            setSheet(false);
            setTimerSheet(true);
          }}
          onChangeSteps={() => {
            setSheet(false);
            setEditing({ was: steps });
          }}
          screenOn={<ScreenOnLine state={screenOn} />}
        />
      )}
      {timerSheet && (
        <SetTimerSheet
          mealId={snap.mealId}
          mealName={snap.meal.name}
          timers={timers}
          onClose={() => setTimerSheet(false)}
        />
      )}
      {leaveSheet}
      <div className={barBottom}>
        {line}
        {step < 0 ? (
          <button
            type="button"
            className={cookAction}
            onClick={() => {
              unlockSound();
              go(0);
            }}
          >
            Start with step 1
          </button>
        ) : (
          <div className="flex gap-2">
            {index > 0 && (
              <button
                type="button"
                aria-label="Back one step"
                className={cookBack}
                onClick={() => go(index - 1)}
              >
                Back
              </button>
            )}
            <button
              type="button"
              className={`${cookAction} flex-1`}
              onClick={() => {
                unlockSound();
                if (last) askLeave("done");
                else go(index + 1);
              }}
            >
              {last ? "Done cooking" : "Next step"}
            </button>
          </div>
        )}
      </div>
    </>,
  );
}
