"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ring, stopRing } from "@/lib/cook/ring";
import { loadTimers, saveTimers } from "@/lib/cook/store";
import { addTime, isDone, markRung, startTimer, stopTimer, toRing, type Timer } from "@/lib/cook/timers";

export interface Timers {
  timers: Timer[];
  now: number;
  start(t: Omit<Timer, "endsAt" | "rang">): "ok" | "full";
  stop(id: string): void;
  more(id: string): void;
  stopAll(): void;
  /** Finished, oldest end first. */
  done: Timer[];
}

/** The ring stops with the last finished timer: stopping or extending one while another is still done leaves it going. */
function quietIfNoneDone(list: Timer[]): void {
  const at = Date.now();
  if (!list.some((t) => isDone(t, at))) stopRing();
}

/** The phone's one timer list, kept by end time. A reload, a back or a sleeping phone changes nothing about when they end. */
export function useTimers(): Timers {
  // Only mounted once the recipe is read on the phone, never rendered by the server, so storage can be read at once.
  const [first] = useState(() => {
    const at = Date.now();
    return { at, list: loadTimers(at) };
  });
  const [timers, setTimers] = useState<Timer[]>(first.list);
  const [now, setNow] = useState(first.at);
  const listRef = useRef<Timer[]>(first.list);

  const commit = useCallback((next: Timer[]) => {
    listRef.current = next;
    setTimers(next);
    saveTimers(next);
  }, []);

  const any = timers.length > 0;
  useEffect(() => {
    if (!any) return;
    const tick = () => setNow(Date.now());
    const id = setInterval(tick, 500);
    const onVisible = () => {
      if (document.visibilityState === "visible") tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", tick);
    };
  }, [any]);

  // Leaving Cook mode (a back, a Done, a link) ends any ring and clears an owed one. The timers stay saved by their end
  // time, so coming back still shows a finished one in words.
  useEffect(() => () => stopRing(), []);

  // A finished timer rings once, while the page is visible. An owed ring still sounds on the next tap.
  useEffect(() => {
    if (document.visibilityState !== "visible") return;
    const due = toRing(listRef.current, now);
    if (due.length === 0) return;
    ring();
    commit(markRung(listRef.current, due.map((t) => t.id)));
  }, [now, commit]);

  const start = useCallback(
    (t: Omit<Timer, "endsAt" | "rang">): "ok" | "full" => {
      const at = Date.now();
      const next = startTimer(listRef.current, t, at);
      if (next === "full") return "full";
      commit(next);
      setNow(at);
      return "ok";
    },
    [commit],
  );

  const stop = useCallback(
    (id: string) => {
      const next = stopTimer(listRef.current, id);
      commit(next);
      quietIfNoneDone(next);
    },
    [commit],
  );

  const more = useCallback(
    (id: string) => {
      const at = Date.now();
      const next = addTime(listRef.current, id, at);
      commit(next);
      setNow(at);
      quietIfNoneDone(next);
    },
    [commit],
  );

  const stopAll = useCallback(() => {
    commit([]);
    stopRing();
  }, [commit]);

  const done = timers.filter((t) => isDone(t, now)).sort((a, b) => a.endsAt - b.endsAt);
  return { timers, now, start, stop, more, stopAll, done };
}
