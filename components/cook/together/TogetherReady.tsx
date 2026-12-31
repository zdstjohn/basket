"use client";

import { useCallback, useEffect, useMemo, useState, type ReactElement } from "react";
import { cookLines } from "@/lib/cook/lines";
import type { CookSnapshot } from "@/lib/cook/store";
import { isDone, secondsLeft } from "@/lib/cook/timers";
import { clockAt, doingWords, minuteOf, planFrom, tasksOf, timelineRows, todayAt, type Task } from "@/lib/cook/together";
import { nextStep, planNow } from "@/lib/cook/together-now";
import { clearTogether, fits, loadTogether, saveTogether, type TogetherParams, type TogetherPlace } from "@/lib/cook/together-store";
import { todayIn } from "@/lib/domain/weeks";
import { WIDE_QUERY, useMediaQuery } from "@/lib/useMediaQuery";
import { LeaveSheet } from "../LeaveSheet";
import { TimerDone } from "../TimerDone";
import { useScreenOn } from "../useScreenOn";
import { useTimers } from "../useTimers";
import { ChangeTimeSheet } from "./ChangeTimeSheet";
import { TimelineView } from "./TimelineView";
import { TogetherStep, type Cooking } from "./TogetherStep";

const USUAL_DINNER = "18:00";

/** This minute, kept up while the screen is open and caught up when the phone wakes. */
function useMinute(): [number, () => number] {
  const [minute, setMinute] = useState(() => minuteOf(Date.now()));
  const tick = useCallback(() => {
    const m = minuteOf(Date.now());
    setMinute(m);
    return m;
  }, []);
  useEffect(() => {
    const id = setInterval(tick, 5000);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("pageshow", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("pageshow", tick);
    };
  }, [tick]);
  return [minute, tick];
}

export function TogetherReady({
  snaps,
  params,
  zone,
  leave,
  finish: finished,
  line,
}: {
  snaps: CookSnapshot[];
  params: TogetherParams;
  zone: string;
  leave: () => Promise<void>;
  /** After Done cooking. */
  finish: () => Promise<void>;
  line: ReactElement | false;
}): ReactElement {
  const dishes = useMemo(() => snaps.map((s, i) => tasksOf({ id: s.mealId, name: s.meal.name, steps: s.steps, totalMinutes: s.totalMinutes }, i)), [snaps]);
  const lines = useMemo(() => snaps.map((s) => cookLines(s.meal, s.people, s.servingsOverride)), [snaps]);
  const [now, tick] = useMinute();
  const timers = useTimers();
  const wide = useMediaQuery(WIDE_QUERY);
  const screenOn = useScreenOn(true);
  const [place, setPlace] = useState<TogetherPlace>(() => {
    const today = todayIn(zone);
    const saved = loadTogether(params, today);
    if (saved && fits(saved, dishes)) return saved;
    const at = minuteOf(Date.now());
    return { day: today, target: todayAt(params.at ?? USUAL_DINNER, at, zone), started: false, done: [], current: null };
  });
  const [view, setView] = useState<"timeline" | "step">(place.started ? "step" : "timeline");
  const [changing, setChanging] = useState(false);
  const [leaving, setLeaving] = useState<"stop" | "done" | null>(null);

  const idOf = useCallback((t: Task) => `${snaps[t.dish].mealId}:part-${t.index}`, [snaps]);
  const list = timers.timers;
  // When a dish's wait ends: its timer knows, after "5 more minutes" too.
  const readyAt = useCallback(
    (t: Task): number | null => {
      const timer = list.find((x) => x.id === idOf(t));
      return timer ? Math.ceil(timer.endsAt / 60_000) : null;
    },
    [list, idOf],
  );
  const plan = useMemo(() => planNow({ dishes, place, now, readyAt }), [dishes, place, now, readyAt]);
  const rows = useMemo(() => timelineRows(dishes, place.done, plan), [dishes, place.done, plan]);

  const put = (next: TogetherPlace) => {
    setPlace(next);
    saveTogether(params, next);
  };
  const go = (to: "timeline" | "step") => {
    setView(to);
    window.scrollTo(0, 0);
  };

  const start = () => {
    const at = tick();
    // What the plan promises now is what "running behind" is measured from.
    const target = Math.max(place.target, planFrom({ dishes, done: [], target: place.target, now: at }).dinner);
    put({ ...place, target, started: true, done: [], current: nextStep({ dishes, done: [], target, now: at }) });
    go("step");
  };
  const next = () => {
    const task = plan.current;
    if (!task) return;
    const at = tick();
    const done = [...place.done, { dish: task.dish, index: task.index, at }];
    // On to this dish's next thing, so its last wait is over, whatever its timer still says.
    for (const t of dishes[task.dish]) if (t.index < task.index) timers.stop(idOf(t));
    if (task.alone > 0) {
      // With six timers running there is no room for one more: the plan still knows when this is ready.
      timers.start({ id: idOf(task), mealId: snaps[task.dish].mealId, mealName: snaps[task.dish].meal.name, name: task.verb, stepIndex: null, seconds: task.alone * 60 });
    }
    put({ ...place, done, current: nextStep({ dishes, done, target: place.target, now: at, readyAt }) });
    go("step");
  };
  const back = () => {
    const last = place.done.at(-1);
    if (!last) {
      go("timeline");
      return;
    }
    const task = dishes[last.dish][last.index];
    timers.stop(idOf(task));
    put({ ...place, done: place.done.slice(0, -1), current: { dish: last.dish, index: last.index, from: tick() } });
    go("step");
  };
  const more = (id: string) => {
    timers.more(id);
    // The step on screen may have been waiting for that timer: look again at what to do now.
    const timer = list.find((x) => x.id === id);
    if (!timer) return;
    const at = tick();
    const extra = Math.max(at, Math.ceil(timer.endsAt / 60_000)) + (timer.seconds < 600 ? 1 : 5);
    const soon = (t: Task) => (idOf(t) === id ? extra : readyAt(t));
    const owner = dishes.flat().find((t) => idOf(t) === id);
    if (place.current && owner?.dish === place.current.dish) {
      put({ ...place, current: nextStep({ dishes, done: place.done, target: place.target, now: at, readyAt: soon }) });
    }
  };

  const finish = () => {
    clearTogether(params);
    void finished();
  };
  const askLeave = (how: "stop" | "done") => {
    if (list.length > 0) setLeaving(how);
    else if (how === "done") finish();
    else void leave();
  };

  // What is going without the cook: each dish's last thing done, until its time is up, and any timer started by hand.
  const parts = place.done.flatMap((d): Cooking[] => {
    const task = dishes[d.dish][d.index];
    const timer = list.find((t) => t.id === idOf(task));
    const until = timer ? Math.ceil(timer.endsAt / 60_000) : d.at + task.alone;
    if (task.alone === 0 || (timer ? isDone(timer, timers.now) : until <= now)) return [];
    if (place.done.some((x) => x.dish === d.dish && x.index > d.index)) return [];
    return [{ key: idOf(task), name: snaps[d.dish].meal.name, doing: `${doingWords(task)} until ${clockAt(until, zone)}`, seconds: timer ? secondsLeft(timer, timers.now) : null }];
  });
  const own = new Set(dishes.flat().map(idOf));
  const here = plan.current ? `${snaps[plan.current.dish].mealId}:step-${plan.current.stepIndex ?? 0}-` : null;
  const byHand = list
    .filter((t) => !own.has(t.id) && !isDone(t, timers.now) && !(here && t.id.startsWith(here)))
    .map((t): Cooking => ({ key: t.id, name: t.mealName, doing: `${t.name} until ${clockAt(Math.ceil(t.endsAt / 60_000), zone)}`, seconds: secondsLeft(t, timers.now) }));
  const cooking = [...parts, ...byHand];

  const rung = timers.done[0];
  const alarm = rung && <TimerDone timer={rung} mealId="" onStop={() => timers.stop(rung.id)} onMore={() => more(rung.id)} />;

  return (
    <>
      {view === "timeline" ? (
        <TimelineView
          snaps={snaps}
          lines={lines}
          plan={plan}
          rows={rows}
          place={place}
          now={now}
          zone={zone}
          wide={wide}
          alarm={alarm}
          screenOn={screenOn}
          line={line}
          onBack={() => (place.started ? go("step") : askLeave("stop"))}
          onChange={() => setChanging(true)}
          onGo={() => (place.started ? go("step") : start())}
        />
      ) : (
        <TogetherStep
          key={plan.current ? `${plan.current.dish}:${plan.current.index}` : "end"}
          snaps={snaps}
          lines={lines}
          plan={plan}
          rows={rows}
          place={place}
          total={dishes.flat().length}
          now={now}
          zone={zone}
          wide={wide}
          timers={timers}
          cooking={cooking}
          alarm={alarm}
          line={line}
          onStop={() => askLeave("stop")}
          onTimeline={() => go("timeline")}
          onBack={back}
          onNext={next}
          onDone={() => askLeave("done")}
        />
      )}
      {changing && (
        <ChangeTimeSheet
          earliest={planNow({ dishes, place: { ...place, target: now }, now, readyAt }).dinner}
          target={plan.dinner}
          zone={zone}
          onClose={() => setChanging(false)}
          onPick={(target) => {
            const at = tick();
            put({ ...place, target, current: place.started ? nextStep({ dishes, done: place.done, target, now: at, readyAt }) : null });
            setChanging(false);
          }}
        />
      )}
      {leaving && (
        <LeaveSheet
          timers={timers}
          onKeep={() => setLeaving(null)}
          onLeave={() => {
            if (leaving === "done") finish();
            else void leave();
          }}
        />
      )}
    </>
  );
}
